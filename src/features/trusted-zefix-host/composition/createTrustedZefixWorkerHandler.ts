import {
  createWorkerTrustedApiHandler,
  type PersistentExternalRequestBudgetPort,
  type TrustedExternalApiExecutionResult,
  type TrustedExternalApiOperation,
  type TrustedExternalApiResolvedOperation,
} from '@ankhorage/api';
import {
  createLindasZefixCompanyDiscoveryRequest,
  createLindasZefixOpenDataApi,
  createZefixPublicRestApi,
  type EndpointTestFetch,
  type EndpointTestFetchInit,
} from '@ankhorage/data-sources';
import { createRuntimeApiCapabilityExecutor } from '@ankhorage/runtime/api-capabilities';

import type { TrustedWorkerDatabaseComposition } from '../../../types/trustedWorkerDatabase.js';

import { createDatabaseRequestRateLimit } from './createDatabaseRequestRateLimit.js';
import {
  createWorkerDatabaseOperations,
  type WorkerDatabaseOperation,
} from './createWorkerDatabaseOperations.js';
import { executeWorkerDatabaseOperationAsync } from './executeWorkerDatabaseOperationAsync.js';
import {
  executeZefixOperationAsync,
  isHostBindingRecord,
  type TrustedLindasZefixOperation,
  type TrustedWorkerExternalOperation,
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
  operations: Readonly<Record<string, TrustedWorkerExternalOperation>>;
  projectId: string;
  /** Durable atomic admission of external provider operations, for example on PostgreSQL. */
  requestBudget: PersistentExternalRequestBudgetPort;
  /** Declared database operations executed generically through the configured `DbAdapter`. */
  database?: TrustedWorkerDatabaseComposition;
  /** Admission of declared database operations; defaults to an in-memory rate limit of this handler. */
  databaseRequestRateLimit?: PersistentExternalRequestBudgetPort;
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

type WorkerExecutionContext =
  | Readonly<{ kind: 'database'; operation: WorkerDatabaseOperation }>
  | Readonly<{ kind: 'lindas-zefix'; operation: TrustedLindasZefixOperation }>
  | Readonly<{ kind: 'zefix'; operation: TrustedZefixOperation }>;

/** The largest fixed-shape LINDAS discovery page a caller may request through this Worker. */
const MAX_LINDAS_DISCOVERY_LIMIT = 100;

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
  const database = createWorkerDatabaseOperations({
    appId: input.appId,
    projectId: input.projectId,
    database: input.database,
  });
  const requestBudget = separateDatabaseAdmission(
    operations,
    input.requestBudget,
    input.databaseRequestRateLimit ?? createDatabaseRequestRateLimit(),
  );
  return createWorkerTrustedApiHandler<WorkerExecutionContext>({
    scope: { appId: input.appId, projectId: input.projectId, environment: input.environment },
    authenticateCallerAsync: input.authenticateCallerAsync,
    broker: {
      requestBudget,
      authorizeAsync: async ({ context, request }) =>
        input
          .authorizeCallerAsync({
            caller: context.caller,
            ...context.scope,
            operationId: request.operationId,
          })
          .catch(() => false),
      resolveOperationAsync: ({ request }) => resolveOperation(operations, database, request),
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

/***
 * Spend the external provider budget only on external operations. The broker reserves after it has
 * authorized and resolved an operation, so every other reservation is a declared database operation.
 */
function separateDatabaseAdmission(
  operations: ReadonlyMap<string, TrustedWorkerExternalOperation>,
  external: PersistentExternalRequestBudgetPort,
  database: PersistentExternalRequestBudgetPort,
): PersistentExternalRequestBudgetPort {
  return {
    reserveAsync: (input) =>
      (resolveExternalOperation(operations, input.operation) === undefined
        ? database
        : external
      ).reserveAsync(input),
  };
}

/*** A Zefix id claims only the exact zefix API and its canonical endpoint. */
function resolveExternalOperation(
  operations: ReadonlyMap<string, TrustedWorkerExternalOperation>,
  identity: Readonly<{ apiId: string; endpointId: string; operationId: string }>,
): TrustedWorkerExternalOperation | undefined {
  const external = operations.get(identity.operationId);
  return external !== undefined &&
    identity.apiId === canonicalApiId(external) &&
    identity.endpointId === canonicalEndpointId(external)
    ? external
    : undefined;
}

/*** Admit allowlisted Zefix operations or declared database operations bound to their own canonical ids. */
function resolveOperation(
  operations: ReadonlyMap<string, TrustedWorkerExternalOperation>,
  database: ReturnType<typeof createWorkerDatabaseOperations>,
  request: Readonly<{ apiId: string; endpointId: string; operationId: string }>,
): TrustedExternalApiResolvedOperation<WorkerExecutionContext> | undefined {
  // Every other api/endpoint/operation identity falls through to the declared database operations.
  const external = resolveExternalOperation(operations, request);
  if (external !== undefined) {
    return {
      executionContext: isLindasZefixOperation(external)
        ? { kind: 'lindas-zefix', operation: external }
        : { kind: 'zefix', operation: external },
      operation: {
        apiId: request.apiId,
        endpointId: request.endpointId,
        operationId: request.operationId,
        ...(isLindasZefixOperation(external) ? {} : { credentialsRequired: true }),
      },
    };
  }
  const declared = database.resolve(request);
  return declared === undefined
    ? undefined
    : {
        executionContext: { kind: 'database', operation: declared },
        operation: {
          apiId: request.apiId,
          endpointId: request.endpointId,
          operationId: request.operationId,
        },
      };
}

/*** Bind each Zefix operation to its one canonical endpoint id. */
function canonicalEndpointId(operation: TrustedWorkerExternalOperation): string {
  if (isLindasZefixOperation(operation)) return 'company-discovery';
  return operation === 'company.search'
    ? 'company-search'
    : operation === 'company.get-by-uid'
      ? 'company-uid'
      : 'legal-forms';
}

/** Resolve the exact external API identity that owns one approved operation. */
function canonicalApiId(operation: TrustedWorkerExternalOperation): string {
  return isLindasZefixOperation(operation) ? 'lindas-zefix' : 'zefix';
}

/** Identify the credential-free, fixed-shape LINDAS company-discovery operation. */
function isLindasZefixOperation(
  operation: TrustedWorkerExternalOperation,
): operation is TrustedLindasZefixOperation {
  return operation === 'lindas-zefix.company.discover';
}

/*** Execute one admitted operation with abort-aware transport and server-side Basic credentials. */
async function executeBrokerOperationAsync(
  fetchImpl: TrustedZefixWorkerFetch,
  execution: Readonly<{
    executionContext: WorkerExecutionContext;
    input: unknown;
    operation: TrustedExternalApiOperation;
    credentials?: Readonly<{ values: Readonly<Record<string, string>> }>;
    signal?: AbortSignal;
  }>,
): Promise<TrustedExternalApiExecutionResult> {
  const { credentials, executionContext, signal } = execution;
  if (executionContext.kind === 'database') {
    return executeWorkerDatabaseOperationAsync(executionContext.operation, execution.input);
  }
  if (executionContext.kind === 'lindas-zefix') {
    return executeLindasZefixOperationAsync(fetchImpl, execution.input, signal);
  }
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
    executionContext.operation,
    execution.input,
  );
  return { status: 'status' in result ? result.status : 200, publicBody: result.body };
}

/** Execute one bounded public LINDAS discovery request without resolving any credential. */
async function executeLindasZefixOperationAsync(
  fetchImpl: TrustedZefixWorkerFetch,
  input: unknown,
  signal: AbortSignal | undefined,
): Promise<TrustedExternalApiExecutionResult> {
  const discovery = readLindasZefixDiscoveryInput(input);
  if (discovery === undefined) return lindasZefixUnavailableResponse();
  try {
    const request = createLindasZefixCompanyDiscoveryRequest(discovery);
    const executor = createRuntimeApiCapabilityExecutor({
      apis: { 'lindas-zefix': createLindasZefixOpenDataApi() },
      fetch: createSingleRequestFetch(fetchImpl, signal),
    });
    const result = await executor({
      capability: 'api.lindas-zefix.company.discover',
      input: request.values,
    });
    return result.ok ? { status: 200, publicBody: result.data } : lindasZefixUnavailableResponse();
  } catch {
    return lindasZefixUnavailableResponse();
  }
}

/** Accept only the fixed geographic LINDAS discovery input shape before creating its SPARQL query. */
function readLindasZefixDiscoveryInput(
  input: unknown,
):
  | Readonly<{ cantonId: number; limit: number; municipalityId?: number; offset?: number }>
  | undefined {
  if (!isHostBindingRecord(input)) return undefined;
  const entries = Object.entries(input);
  const allowed = new Set(['cantonId', 'limit', 'municipalityId', 'offset']);
  if (!entries.every(([key]) => allowed.has(key))) return undefined;
  const { cantonId, limit, municipalityId, offset } = input;
  if (
    typeof cantonId !== 'number' ||
    typeof limit !== 'number' ||
    limit > MAX_LINDAS_DISCOVERY_LIMIT ||
    (municipalityId !== undefined && typeof municipalityId !== 'number') ||
    (offset !== undefined && typeof offset !== 'number')
  )
    return undefined;
  return {
    cantonId,
    limit,
    ...(typeof municipalityId === 'number' ? { municipalityId } : {}),
    ...(typeof offset === 'number' ? { offset } : {}),
  };
}

/** Return the one caller-safe failure representation for public LINDAS execution failures. */
function lindasZefixUnavailableResponse(): TrustedExternalApiExecutionResult {
  return { status: 502, publicBody: { error: { code: 'lindas_zefix_unavailable' } } };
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
