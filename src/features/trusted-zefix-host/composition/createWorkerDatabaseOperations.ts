import {
  type ApiOperationBinding,
  type ApiRuntime,
  composeAuthorizedApiRuntime,
  type TrustedExternalApiBrokerRequest,
} from '@ankhorage/api';

import type { TrustedWorkerDatabaseComposition } from '../../../types/trustedWorkerDatabase.js';

/*** One declared database operation resolved against the composed runtime of its API. */
export interface WorkerDatabaseOperation {
  readonly binding: ApiOperationBinding;
  readonly runtime: ApiRuntime;
}

/*** Database operations of one Worker request, composed from trusted server-side configuration. */
export interface WorkerDatabaseOperations {
  /** Resolve only an operation whose API, endpoint and operation ids all match the request. */
  resolve(request: TrustedExternalApiBrokerRequest): undefined | WorkerDatabaseOperation;
}

/*** Compose the published authorized API runtime for every declared database-only API. */
export function createWorkerDatabaseOperations(
  input: Readonly<{
    appId: string;
    database: TrustedWorkerDatabaseComposition | undefined;
    projectId: string;
  }>,
): WorkerDatabaseOperations {
  const { database } = input;
  const runtimes = new Map(
    (database?.apis ?? []).map((definition) => [
      definition.id,
      composeAuthorizedApiRuntime({
        definition,
        context: { appId: input.appId, projectId: input.projectId },
        // Database operations never target owner handlers; a non-database declaration is a composition error.
        resolveHandler: () => undefined,
        // The broker has already authorized the verified caller for this exact operation id; the runtime
        // policy admits only bindings of the trusted definition and denies everything else.
        authorizeAsync: ({ binding }) => runtimeOwnsBinding(definition.id, binding),
        ...(database === undefined
          ? {}
          : {
              database: {
                dataSources: database.dataSources,
                resolveAdapter: database.resolveAdapter,
              },
            }),
      }),
    ]),
  );
  return {
    resolve: (request) => {
      const runtime = runtimes.get(request.apiId);
      const binding = runtime?.getBinding(request.operationId);
      return runtime !== undefined && binding?.endpoint.id === request.endpointId
        ? { runtime, binding }
        : undefined;
    },
  };
}

/*** Admit only bindings that belong to the trusted API definition. */
function runtimeOwnsBinding(apiId: string, binding: ApiOperationBinding): boolean {
  return binding.definition.id === apiId;
}
