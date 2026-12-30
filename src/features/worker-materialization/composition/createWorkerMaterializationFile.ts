import type { InfraEnvironmentSpec } from '@ankhorage/contracts/infra';
import { quoteJavaScriptString } from '@ankhorage/utility/string';

import type { WorkerDatabaseApis } from '../../../types/trustedWorkerDatabase.js';
import {
  LOCAL_HOST_ENTRY_SOURCE_PATH,
  WORKER_DATABASE_SOURCE_PATH,
  WORKER_ENTRY_SOURCE_PATH,
  WORKER_WEB_DIRECTORY,
} from '../constants/worker.js';

/** Lifetime requests per budget key admitted when an environment declares no request budget. */
const WORKER_REQUEST_LIMIT = 10;

interface WorkerMaterializationFile {
  readonly relativePath: string;
  readonly source: string;
}

interface WorkerEntryInput {
  readonly appId: string;
  readonly environment: string;
  readonly operations: Readonly<Record<string, string>>;
  readonly projectId: string;
  readonly database?: WorkerDatabaseApis;
  readonly requestBudget?: InfraEnvironmentSpec['requestBudget'];
}

/*** Render the generated Worker entry for either trusted API operations or a static-only application. */
export function createWorkerMaterializationFile(
  input?: WorkerEntryInput,
): WorkerMaterializationFile {
  return {
    relativePath: WORKER_ENTRY_SOURCE_PATH,
    source: input === undefined ? createStaticWorkerEntrySource() : createWorkerEntrySource(input),
  };
}

/*** Render the self-hosted server entry with the same composition as the Worker entry. */
export function createLocalHostMaterializationFile(
  input: WorkerEntryInput,
): WorkerMaterializationFile {
  return {
    relativePath: LOCAL_HOST_ENTRY_SOURCE_PATH,
    source: `${renderHostImports('createTrustedZefixLocalHost', input.database)}

// Server-only: run with Bun; every value below is read from the server process environment.
// DATABASE_URL and ANKH_AUTH_ALLOWED_SUBJECTS are server secrets;${renderZefixCredentialsBinding(input.operations)}
// NEON_AUTH_BASE_URL and NEON_AUTH_JWKS_URL come from the provisioned Neon Auth outputs.
// ANKH_HOST_ALLOWED_ORIGINS names the browser origins of the application.
const host = createTrustedZefixLocalHost(${renderHostInput(input)});

export default {
  hostname: process.env.ANKH_HOST_HOSTNAME ?? '127.0.0.1',
  port: Number(process.env.ANKH_HOST_PORT ?? '3333'),
  maxRequestBodySize: 1_048_576,
  fetch: (request: Request): Promise<Response> => host.fetch(request, process.env),
};
`,
  };
}

/*** Render the imports of one trusted host composition. */
function renderHostImports(factory: string, database: undefined | WorkerDatabaseApis): string {
  return `import { createNeonServerCallerAuthenticationPort } from '@ankhorage/auth-neon';
import { ${database === undefined ? '' : 'createNeonPostgresAdapter, '}createNeonPostgresRequestBudget } from '@ankhorage/db-postgres';
import { ${factory} } from '@ankhorage/projects/worker';
${database === undefined ? '' : "\nimport database from './database.js';"}`;
}

/*** Render the Worker module that delegates trusted API operations to the published host boundary. */
function createWorkerEntrySource(input: WorkerEntryInput): string {
  return `${renderHostImports('createTrustedZefixWorkerEntry', input.database)}

// Server-only: bundled to dist/worker/index.js, never into the public ${WORKER_WEB_DIRECTORY} assets.
// DATABASE_URL and ANKH_AUTH_ALLOWED_SUBJECTS are Worker secret bindings;${renderZefixCredentialsBinding(input.operations)}
// NEON_AUTH_BASE_URL and NEON_AUTH_JWKS_URL are bound from the provisioned Neon Auth outputs.
export default createTrustedZefixWorkerEntry(${renderHostInput(input)});
`;
}

/*** Render the one host input shared by the Worker entry and the self-hosted server. */
function renderHostInput(input: WorkerEntryInput): string {
  return `{
  appId: ${quoteJavaScriptString(input.appId)},
  projectId: ${quoteJavaScriptString(input.projectId)},
  environment: ${quoteJavaScriptString(input.environment)},
  operations: ${renderWorkerOperations(input.operations)},${renderWorkerDatabase(input.database)}
  createCallerAuthentication: (env) =>
    createNeonServerCallerAuthenticationPort({
      authUrl: env.NEON_AUTH_BASE_URL ?? '',
      ...(env.NEON_AUTH_JWKS_URL === undefined ? {} : { jwksUrl: env.NEON_AUTH_JWKS_URL }),
    }),
  createRequestBudget: (env) =>
    createNeonPostgresRequestBudget({
      connectionString: env.DATABASE_URL ?? '',
${renderRequestBudget(input.requestBudget)}
    }),
}`;
}

/***
 * Render the external request budget that the target environment declares. The budget is shared by
 * every allowed caller and kept separately per external API by the budget key.
 */
function renderRequestBudget(budget: InfraEnvironmentSpec['requestBudget']): string {
  const declared: NonNullable<InfraEnvironmentSpec['requestBudget']> = budget ?? {
    limit: WORKER_REQUEST_LIMIT,
  };
  const { limit, windowMs, minIntervalMs, timeoutMs } = declared;
  return Object.entries({ limit, windowMs, minIntervalMs, timeoutMs })
    .flatMap(([setting, value]) => (value === undefined ? [] : [`      ${setting}: ${value},`]))
    .join('\n');
}

/** Include the Zefix credential binding only when a declared operation can actually use it. */
function renderZefixCredentialsBinding(operations: Readonly<Record<string, string>>): string {
  return Object.values(operations).some((operation) => !operation.startsWith('lindas-zefix.'))
    ? '\n// ZEFIX_CREDENTIALS is a Worker secret binding for the declared Zefix operations.'
    : '';
}

/*** Render the declared Worker operation map in the generated application's canonical source format. */
function renderWorkerOperations(operations: Readonly<Record<string, string>>): string {
  const rendered = Object.entries(operations)
    .sort(([left], [right]) => left.localeCompare(right, undefined, { numeric: true }))
    .map(([operationId, operation]) => {
      return `    ${quoteJavaScriptString(operationId)}: ${quoteJavaScriptString(operation)},`;
    })
    .join('\n');
  return rendered === '' ? '{}' : `{\n${rendered}\n  }`;
}

/*** Render the declared database operations with the provider boundary that binds their adapter. */
function renderWorkerDatabase(database: undefined | WorkerDatabaseApis): string {
  return database === undefined
    ? ''
    : `
  database: {
    apis: database.apis,
    dataSources: database.dataSources,
    createAdapter: (env) => createNeonPostgresAdapter({ connectionString: env.DATABASE_URL ?? '' }),
  },`;
}

/*** Render the declarative database plan as a bounded parsed literal outside executable Worker code. */
export function createWorkerDatabaseMaterializationFile(
  database: WorkerDatabaseApis,
  relativePath: string = WORKER_DATABASE_SOURCE_PATH,
): WorkerMaterializationFile {
  return {
    relativePath,
    source: createWorkerDatabaseSource(database),
  };
}

/*** Render database declarations with the same parser-safe serialization used for generated manifests. */
function createWorkerDatabaseSource(database: WorkerDatabaseApis): string {
  const serializedDatabase = JSON.stringify(database)
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
  const sourceLiteral = `'${serializedDatabase.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
  return `import type { TrustedZefixWorkerDatabase } from '@ankhorage/projects/worker';

export default JSON.parse(
  ${sourceLiteral},
) as Pick<TrustedZefixWorkerDatabase, 'apis' | 'dataSources'>;
`;
}

/*** Render the Worker module for an application without server APIs: every Worker-routed request is unknown. */
function createStaticWorkerEntrySource(): string {
  return `// Server-only: bundled to dist/worker/index.js, never into the public ${WORKER_WEB_DIRECTORY} assets.
// This application declares no server API, so the Worker serves none.
export default {
  fetch: (): Response =>
    Response.json(
      { error: { code: 'not_found' } },
      { status: 404, headers: { 'cache-control': 'no-store' } },
    ),
};
`;
}
