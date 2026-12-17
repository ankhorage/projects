import {
  createWorkerTrustedApiHandler,
  type PersistentExternalRequestBudgetPort,
  type TrustedExternalApiOperation,
} from '@ankhorage/api';
import {
  createZefixPublicRestApi,
  type EndpointTestFetch,
  type EndpointTestFetchInit,
} from '@ankhorage/data-sources';
import { createRuntimeApiCapabilityExecutor } from '@ankhorage/runtime/api-capabilities';

import {
  executeZefixOperationAsync,
  isHostBindingRecord,
  type TrustedZefixOperation,
} from './zefixOperations.js';

/*** Basic credentials resolved by the trusted host, for example from a Worker secret binding. */
export type TrustedZefixWorkerCredentials = Readonly<{ password: string; username: string }>;

/*** Outbound transport that receives the reservation's abort signal and must not follow redirects. */
export type TrustedZefixWorkerFetch = (
  url: string,
  init: EndpointTestFetchInit & Readonly<{ redirect: 'error'; signal?: AbortSignal }>,
) => ReturnType<EndpointTestFetch>;

export type CreateTrustedZefixWorkerHandlerInput = Readonly<{
  appId: string;
  environment: string;
  /** The application allowlist: broker operation ids permitted to reach each Zefix operation. */
  operations: Readonly<Record<string, TrustedZefixOperation>>;
  projectId: string;
  /** Durable atomic admission, for example the PostgreSQL request budget. */
  requestBudget: PersistentExternalRequestBudgetPort;
  fetch?: TrustedZefixWorkerFetch;
  /** Verify the caller session, for example with Neon Auth; never trust caller-supplied identity. */
  authenticateCallerAsync: (request: Request) => Promise<unknown>;
  authorizeCallerAsync: (
    input: Readonly<{
      appId: string;
      caller: unknown;
      environment: string;
      operationId: string;
      projectId: string;
    }>,
  ) => Promise<boolean>;
  resolveCredentialsAsync: () => Promise<TrustedZefixWorkerCredentials | undefined>;
}>;

type ZefixBrokerOperation = TrustedExternalApiOperation &
  Readonly<{ zefix: TrustedZefixOperation }>;

/*** Compose the Fetch-standard Zefix Worker handler from injected, provider-neutral host ports. */
export function createTrustedZefixWorkerHandler(
  input: CreateTrustedZefixWorkerHandlerInput,
): (request: Request) => Promise<Response> {
  if (!input.appId.trim() || !input.projectId.trim() || !input.environment.trim())
    throw new Error(
      'Trusted Zefix host requires immutable app, project, and environment identities.',
    );
  const operations = new Map(Object.entries(input.operations));
  const fetchImpl: TrustedZefixWorkerFetch = input.fetch ?? defaultFetchAsync;
  return createWorkerTrustedApiHandler<ZefixBrokerOperation>({
    scope: { appId: input.appId, projectId: input.projectId, environment: input.environment },
    authenticateCallerAsync: input.authenticateCallerAsync,
    broker: {
      requestBudget: input.requestBudget,
      authorizeAsync: async ({ context, request }) =>
        input
          .authorizeCallerAsync({
            caller: context.caller,
            ...context.scope,
            operationId: request.operationId,
          })
          .catch(() => false),
      resolveOperationAsync: ({ request }) => resolveOperation(operations, request),
      validateInputAsync: ({ input: value }) => {
        if (!isHostBindingRecord(value)) throw new TypeError('Invalid operation input.');
        return value;
      },
      resolveCredentialsAsync: async () => {
        const credentials = await input.resolveCredentialsAsync();
        return credentials === undefined ? undefined : { values: { ...credentials } };
      },
      executeOperationAsync: (execution) => executeBrokerOperationAsync(fetchImpl, execution),
    },
  });
}

/*** Admit only allowlisted operation ids bound to their one canonical Zefix endpoint. */
function resolveOperation(
  operations: ReadonlyMap<string, TrustedZefixOperation>,
  request: Readonly<{ apiId: string; endpointId: string; operationId: string }>,
): undefined | ZefixBrokerOperation {
  const zefix = operations.get(request.operationId);
  return zefix !== undefined &&
    request.apiId === 'zefix' &&
    request.endpointId === canonicalEndpointId(zefix)
    ? {
        apiId: 'zefix',
        endpointId: request.endpointId,
        operationId: request.operationId,
        credentialsRequired: true,
        zefix,
      }
    : undefined;
}

/*** Bind each Zefix operation to its one canonical endpoint id. */
function canonicalEndpointId(operation: TrustedZefixOperation): string {
  return operation === 'company.search'
    ? 'company-search'
    : operation === 'company.get-by-uid'
      ? 'company-uid'
      : 'legal-forms';
}

/*** Execute one admitted operation with abort-aware transport and server-side Basic credentials. */
async function executeBrokerOperationAsync(
  fetchImpl: TrustedZefixWorkerFetch,
  execution: Readonly<{
    input: unknown;
    operation: ZefixBrokerOperation;
    credentials?: Readonly<{ values: Readonly<Record<string, string>> }>;
    signal?: AbortSignal;
  }>,
): Promise<{ publicBody: unknown; status: number }> {
  const { credentials, signal } = execution;
  const executor = createRuntimeApiCapabilityExecutor({
    apis: { zefix: createZefixPublicRestApi() },
    credentialResolver: () =>
      Promise.resolve(
        credentials === undefined
          ? undefined
          : {
              headers: {
                authorization: `Basic ${btoa(`${credentials.values.username}:${credentials.values.password}`)}`,
              },
            },
      ),
    // Every admitted execution is abortable and issues at most the one Zefix request.
    fetch: createSingleRequestFetch(fetchImpl, signal),
  });
  const result = await executeZefixOperationAsync(
    executor,
    execution.operation.zefix,
    execution.input,
  );
  return { status: 'status' in result ? result.status : 200, publicBody: result.body };
}

/*** Allow exactly one upstream request per reservation: no second call, redirect or retry. */
function createSingleRequestFetch(
  fetchImpl: TrustedZefixWorkerFetch,
  signal: AbortSignal | undefined,
): EndpointTestFetch {
  const state = { used: false };
  return (url, init) => {
    if (state.used) return Promise.reject(new Error('Only one upstream request is permitted.'));
    state.used = true;
    return fetchImpl(url, {
      ...init,
      redirect: 'error',
      ...(signal === undefined ? {} : { signal }),
    });
  };
}

/*** Use the platform fetch and expose only the response surface the runtime executor reads. */
async function defaultFetchAsync(
  url: string,
  init: Parameters<TrustedZefixWorkerFetch>[1],
): ReturnType<TrustedZefixWorkerFetch> {
  const response = await fetch(url, init);
  return { status: response.status, text: () => response.text() };
}
