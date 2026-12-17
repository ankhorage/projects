import { type ApiRequest, type ComposeAuthorizedApiRuntimeOptions } from '@ankhorage/api';
import {
  type FastifyInstance,
  registerAuthorizedFastifyApiAsync,
  type RegisterFastifyApiOptions,
} from '@ankhorage/api-fastify';
import type { InternalRestApiDefinition } from '@ankhorage/contracts/data';
import { createZefixPublicRestApi, type EndpointTestFetch } from '@ankhorage/data-sources';
import { createRuntimeApiCapabilityExecutor } from '@ankhorage/runtime/api-capabilities';
import type { SecretStoreAdapter } from '@ankhorage/secrets/port';

import { CAPABILITIES } from '../../../capabilities/index.js';

import { executeZefixOperationAsync, type TrustedZefixOperation } from './zefixOperations.js';

export type CreateTrustedZefixHostInput = Readonly<{
  appId: string;
  definition: InternalRestApiDefinition;
  environment: string;
  operations: Readonly<Record<string, TrustedZefixOperation>>;
  projectId: string;
  secretStore: SecretStoreAdapter;
  fetch?: EndpointTestFetch;
  authenticateCallerAsync: (request: ApiRequest) => Promise<unknown>;
  authorizeCallerAsync: (
    input: Readonly<{
      appId: string;
      caller: unknown;
      environment: string;
      operationId: string;
      projectId: string;
    }>,
  ) => Promise<boolean>;
}>;

export type TrustedZefixHost = Readonly<{
  composition: ComposeAuthorizedApiRuntimeOptions;
  registerFastifyAsync: (
    server: FastifyInstance,
    options?: RegisterFastifyApiOptions,
  ) => Promise<unknown>;
}>;

/*** Compose declared Zefix operations into an authenticated, project-scoped trusted host. */
export function createTrustedZefixHost(input: CreateTrustedZefixHostInput): TrustedZefixHost {
  assertHostIdentity(input);
  const executor = createRuntimeApiCapabilityExecutor({
    apis: { zefix: createZefixPublicRestApi() },
    credentialResolver: createZefixCredentialResolver(input),
    ...(input.fetch === undefined ? {} : { fetch: input.fetch }),
  });
  const composition: ComposeAuthorizedApiRuntimeOptions = {
    definition: input.definition,
    context: { appId: input.appId, projectId: input.projectId },
    authorizeAsync: async ({ binding, request }) =>
      authorizeRequestAsync(input, binding.operationId, request),
    resolveHandler: createZefixHandlerResolver(input, executor),
  };
  return {
    composition,
    registerFastifyAsync: (server, options) =>
      registerAuthorizedFastifyApiAsync(server, composition, options),
  };
}

/*** Resolve only declared, read-only Zefix handlers with their matching capability and method. */
function createZefixHandlerResolver(
  input: CreateTrustedZefixHostInput,
  executor: ReturnType<typeof createRuntimeApiCapabilityExecutor>,
) {
  return ({
    binding,
    declaration,
    context,
  }: Parameters<NonNullable<ComposeAuthorizedApiRuntimeOptions['resolveHandler']>>[0]) => {
    const operation = input.operations[binding.operationId];
    const capability = resolveCapability(operation);
    const { method } = binding.operation;
    if (
      !operation ||
      declaration.capability !== capability?.id ||
      binding.operation.intent !== 'read' ||
      method === undefined ||
      !isCanonicalOperationMethod(operation, method)
    )
      return undefined;
    return {
      capability,
      approval: {
        operationId: binding.operationId,
        intent: binding.operation.intent,
        method,
        capabilityId: capability.id,
        owner: capability.owner,
        scope: context,
      },
      handler: async (request: ApiRequest) =>
        executeZefixOperationAsync(
          executor,
          operation,
          operation === 'company.search'
            ? request.body
            : operation === 'company.get-by-uid'
              ? { id: request.params.id }
              : undefined,
        ),
    };
  };
}

/*** Bind each exposed host declaration to the one canonical Zefix HTTP method. */
function isCanonicalOperationMethod(operation: TrustedZefixOperation, method: string): boolean {
  return (
    (operation === 'company.search' && method === 'POST') ||
    (operation === 'company.get-by-uid' && method === 'GET') ||
    (operation === 'legal-form.list' && method === 'GET')
  );
}

/*** Deny before the operation handler can resolve a Vault secret or contact Zefix. */
async function authorizeRequestAsync(
  input: CreateTrustedZefixHostInput,
  operationId: string,
  request: ApiRequest,
): Promise<boolean> {
  try {
    const caller = await input.authenticateCallerAsync(request);
    return caller === undefined
      ? false
      : input.authorizeCallerAsync({
          caller,
          appId: input.appId,
          projectId: input.projectId,
          environment: input.environment,
          operationId,
        });
  } catch {
    return false;
  }
}

/*** Resolve Basic credentials only for the canonical Zefix reference and immutable server scope. */
function createZefixCredentialResolver(input: CreateTrustedZefixHostInput) {
  return async (credential: Readonly<{ id: string; kind: string }>) => {
    if (credential.id !== 'zefix-credentials' || credential.kind !== 'basic') return undefined;
    const result = await input.secretStore.resolve({
      scope: { projectId: input.projectId, environment: input.environment },
      ref: 'zefix-credentials',
    });
    const username = result.ok ? result.data.username : undefined;
    const password = result.ok ? result.data.password : undefined;
    return typeof username === 'string' && typeof password === 'string'
      ? { headers: { authorization: `Basic ${btoa(`${username}:${password}`)}` } }
      : undefined;
  };
}

/*** Resolve the one Projects-owned capability permitted for each declared Zefix operation. */
function resolveCapability(operation: TrustedZefixOperation | undefined) {
  const id =
    operation === 'company.search'
      ? 'projects.zefix.search'
      : operation === 'company.get-by-uid'
        ? 'projects.zefix.get-by-uid'
        : operation === 'legal-form.list'
          ? 'projects.zefix.legal-forms.list'
          : undefined;
  return CAPABILITIES.find((candidate) => candidate.id === id);
}

/*** Reject incomplete immutable host configuration before Fastify routes are registered. */
function assertHostIdentity(input: CreateTrustedZefixHostInput) {
  if (!input.appId.trim() || !input.projectId.trim() || !input.environment.trim())
    throw new Error(
      'Trusted Zefix host requires immutable app, project, and environment identities.',
    );
}
