import type { PersistentExternalRequestBudgetPort } from '@ankhorage/api';
import type { DataSourceRegistry, InternalRestApiDefinition } from '@ankhorage/contracts/data';

import type { TrustedWorkerDatabaseAdapter } from '../../../types/trustedWorkerDatabase.js';

import { createDatabaseRequestRateLimit } from './createDatabaseRequestRateLimit.js';
import {
  createTrustedZefixWorkerHandler,
  type TrustedZefixWorkerCredentials,
} from './createTrustedZefixWorkerHandler.js';
import { toTrustedBrokerRequestAsync } from './toTrustedBrokerRequestAsync.js';
import type { TrustedWorkerExternalOperation } from './zefixOperations.js';

/** Acquisition authorizes exactly two configured subjects; any other configuration denies access. */
const REQUIRED_SUBJECT_COUNT = 2;

/*** Worker bindings; every value is resolved server-side and never reaches the client bundle. */
export type TrustedZefixWorkerEnvironment = Readonly<Record<string, string | undefined>>;

/*** Provider-neutral caller verification port, structurally compatible with `@ankhorage/auth`. */
export interface TrustedZefixWorkerCallerAuthentication {
  authenticateCaller(
    input: Readonly<{ credential?: string }>,
  ): Promise<Readonly<{ status: string; caller?: Readonly<{ id: string }> }>>;
}

/*** Durable request budget with its explicit schema and connection lifecycle. */
export interface TrustedZefixWorkerRequestBudget extends PersistentExternalRequestBudgetPort {
  close(): Promise<void>;
  ensureSchemaAsync(): Promise<void>;
}

/*** Declared database operations plus the provider boundary that builds their adapter per request. */
export type TrustedZefixWorkerDatabase = Readonly<{
  apis: readonly InternalRestApiDefinition[];
  dataSources: DataSourceRegistry;
  /** Build the configured adapter from the Worker bindings, for example on Neon PostgreSQL. */
  createAdapter: (env: TrustedZefixWorkerEnvironment) => TrustedWorkerDatabaseAdapter;
}>;

export type CreateTrustedZefixWorkerEntryInput = Readonly<{
  appId: string;
  environment: string;
  operations: Readonly<Record<string, TrustedWorkerExternalOperation>>;
  projectId: string;
  /** Declared database operations; the adapter is created and closed with each request. */
  database?: TrustedZefixWorkerDatabase;
  /** Build the caller verifier from the Worker bindings, for example with Neon Auth. */
  createCallerAuthentication: (
    env: TrustedZefixWorkerEnvironment,
  ) => TrustedZefixWorkerCallerAuthentication;
  /** Build the durable external provider budget, for example on Neon PostgreSQL. */
  createRequestBudget: (env: TrustedZefixWorkerEnvironment) => TrustedZefixWorkerRequestBudget;
}>;

/*** A Cloudflare Worker module whose fetch handler resolves every binding server-side. */
export interface TrustedZefixWorkerEntry {
  fetch(request: Request, env: TrustedZefixWorkerEnvironment): Promise<Response>;
}

/***
 * Compose the deployable Worker entry from injected adapters and server-side bindings. Declared
 * database operations are served on their REST routes, as the generated client addresses them, and
 * on the broker route.
 */
export function createTrustedZefixWorkerEntry(
  input: CreateTrustedZefixWorkerEntryInput,
): TrustedZefixWorkerEntry {
  // One request-scoped adapter serves exactly one declared data source; never share it across several.
  if (input.database !== undefined && Object.keys(input.database.dataSources).length > 1) {
    throw new Error('The Worker database composition supports exactly one data source.');
  }
  // The budget table is created at most once per isolate; a failure is retried, never skipped.
  const schema = { ready: false };
  // Database admissions outlive requests, so the rate limit belongs to the entry, not to a handler.
  const databaseRequestRateLimit = createDatabaseRequestRateLimit();
  return {
    fetch: async (request, env) => {
      const translated = await toTrustedBrokerRequestAsync(request, input.database?.apis ?? []);
      if (translated instanceof Response) return translated;
      const budget = createBudget(input, env);
      if (budget === undefined) return unavailable();
      const adapter = createDatabaseAdapter(input, env);
      if (adapter === null) {
        await budget.close().catch(() => undefined);
        return unavailable();
      }
      try {
        if (!schema.ready) {
          await budget.ensureSchemaAsync();
          schema.ready = true;
        }
        return await createRequestHandler(input, env, {
          requestBudget: budget,
          databaseRequestRateLimit,
          adapter,
        })(translated);
      } catch {
        return unavailable();
      } finally {
        await budget.close().catch(() => undefined);
        await adapter?.close().catch(() => undefined);
      }
    },
  };
}

/*** Create the budget, treating any construction failure as an unavailable host. */
function createBudget(
  input: CreateTrustedZefixWorkerEntryInput,
  env: TrustedZefixWorkerEnvironment,
): TrustedZefixWorkerRequestBudget | undefined {
  try {
    return input.createRequestBudget(env);
  } catch {
    return undefined;
  }
}

/*** Create the request-scoped database adapter: undefined without declared operations, null when it cannot be built. */
function createDatabaseAdapter(
  input: CreateTrustedZefixWorkerEntryInput,
  env: TrustedZefixWorkerEnvironment,
): null | TrustedWorkerDatabaseAdapter | undefined {
  if (input.database === undefined) return undefined;
  try {
    return input.database.createAdapter(env);
  } catch {
    return null;
  }
}

/*** Bind the shared trusted handler to this request's verified, allow-listed caller and secrets. */
function createRequestHandler(
  input: CreateTrustedZefixWorkerEntryInput,
  env: TrustedZefixWorkerEnvironment,
  ports: Readonly<{
    adapter: TrustedWorkerDatabaseAdapter | undefined;
    databaseRequestRateLimit: PersistentExternalRequestBudgetPort;
    requestBudget: TrustedZefixWorkerRequestBudget;
  }>,
): (request: Request) => Promise<Response> {
  const { adapter, databaseRequestRateLimit, requestBudget } = ports;
  const authentication = input.createCallerAuthentication(env);
  const allowedSubjects = parseAllowedSubjects(env.ANKH_AUTH_ALLOWED_SUBJECTS);
  return createTrustedZefixWorkerHandler({
    appId: input.appId,
    projectId: input.projectId,
    environment: input.environment,
    operations: input.operations,
    requestBudget,
    databaseRequestRateLimit,
    ...(input.database === undefined || adapter === undefined
      ? {}
      : {
          database: {
            apis: input.database.apis,
            dataSources: input.database.dataSources,
            resolveAdapter: ({ dataSource }) =>
              Object.keys(input.database?.dataSources ?? {}).includes(dataSource.id)
                ? adapter
                : undefined,
          },
        }),
    authenticateCallerAsync: async (request) => {
      const result = await authentication.authenticateCaller(
        withCredential(readBearerCredential(request)),
      );
      return result.status === 'authenticated' ? result.caller : undefined;
    },
    // Deny every caller unless the server-side allow-list names their verified subject.
    authorizeCallerAsync: ({ caller }) =>
      Promise.resolve(isCallerWithId(caller) && allowedSubjects.has(caller.id)),
    resolveCredentialsAsync: () => Promise.resolve(parseCredentials(env.ZEFIX_CREDENTIALS)),
  });
}

/*** Read the bearer credential from the Authorization header only. */
function readBearerCredential(request: Request): string | undefined {
  const match = /^Bearer\s+(\S+)$/iu.exec(request.headers.get('authorization')?.trim() ?? '');
  return match?.[1];
}

/*** Keep the optional credential property absent rather than undefined. */
function withCredential(credential: string | undefined): Readonly<{ credential?: string }> {
  return credential === undefined ? {} : { credential };
}

/*** Parse the server-side subject allow-list: exactly two distinct subject IDs, otherwise nobody is allowed. */
function parseAllowedSubjects(value: string | undefined): ReadonlySet<string> {
  const subjects = (value ?? '')
    .split(/[\s,]+/u)
    .map((subject) => subject.trim())
    .filter((subject) => subject.length > 0);
  const distinct = new Set(subjects);
  return subjects.length === REQUIRED_SUBJECT_COUNT && distinct.size === REQUIRED_SUBJECT_COUNT
    ? distinct
    : new Set();
}

/*** Parse the server-side Zefix Basic credentials; malformed values count as unavailable. */
function parseCredentials(value: string | undefined): TrustedZefixWorkerCredentials | undefined {
  try {
    const parsed: unknown = JSON.parse(value ?? '');
    return isCredentialRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/*** Narrow parsed JSON to non-empty Basic credentials. */
function isCredentialRecord(value: unknown): value is TrustedZefixWorkerCredentials {
  return (
    typeof value === 'object' &&
    value !== null &&
    'username' in value &&
    'password' in value &&
    typeof value.username === 'string' &&
    typeof value.password === 'string' &&
    value.username.length > 0 &&
    value.password.length > 0
  );
}

/*** Narrow the verified caller to an identity-bearing record. */
function isCallerWithId(caller: unknown): caller is Readonly<{ id: string }> {
  return (
    typeof caller === 'object' && caller !== null && 'id' in caller && typeof caller.id === 'string'
  );
}

/*** Return the one caller-safe response for any host failure. */
function unavailable(): Response {
  return Response.json(
    { error: { code: 'external_request_unavailable' } },
    { status: 503, headers: { 'cache-control': 'no-store' } },
  );
}
