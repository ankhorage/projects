import { quoteJavaScriptString } from '@ankhorage/utility/string';

import { WORKER_ENTRY_SOURCE_PATH, WORKER_WEB_DIRECTORY } from '../constants/worker.js';

/** Maximum requests per budget key admitted by the generated Worker. */
const WORKER_REQUEST_LIMIT = 10;

interface WorkerMaterializationFile {
  readonly relativePath: string;
  readonly source: string;
}

interface WorkerEntryInput {
  readonly appId: string;
  readonly projectId: string;
  readonly environment: string;
  readonly operations: readonly string[];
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

/*** Render the Worker module that delegates trusted API operations to the published host boundary. */
function createWorkerEntrySource(input: WorkerEntryInput): string {
  return `import { createNeonServerCallerAuthenticationPort } from '@ankhorage/auth-neon';
import { createNeonPostgresRequestBudget } from '@ankhorage/db-postgres';
import { createTrustedZefixWorkerEntry } from '@ankhorage/projects/worker';

// Server-only: bundled to dist/worker/index.js, never into the public ${WORKER_WEB_DIRECTORY} assets.
// DATABASE_URL, ZEFIX_CREDENTIALS and ANKH_AUTH_ALLOWED_SUBJECTS are Worker secret bindings;
// NEON_AUTH_BASE_URL and NEON_AUTH_JWKS_URL are bound from the provisioned Neon Auth outputs.
export default createTrustedZefixWorkerEntry({
  appId: ${quoteJavaScriptString(input.appId)},
  projectId: ${quoteJavaScriptString(input.projectId)},
  environment: ${quoteJavaScriptString(input.environment)},
  operations: {
${renderWorkerOperations(input.operations)}
  },
  createCallerAuthentication: (env) =>
    createNeonServerCallerAuthenticationPort({
      authUrl: env.NEON_AUTH_BASE_URL ?? '',
      ...(env.NEON_AUTH_JWKS_URL === undefined ? {} : { jwksUrl: env.NEON_AUTH_JWKS_URL }),
    }),
  createRequestBudget: (env) =>
    createNeonPostgresRequestBudget({
      connectionString: env.DATABASE_URL ?? '',
      limit: ${WORKER_REQUEST_LIMIT},
    }),
});
`;
}

/*** Render the declared Worker operation map in the generated application's canonical source format. */
function renderWorkerOperations(operations: readonly string[]): string {
  return operations
    .map(
      (operation) =>
        `    ${quoteJavaScriptString(operation)}: ${quoteJavaScriptString(operation)},`,
    )
    .join('\n');
}

/*** Render the Worker module for an application without server APIs: every Worker-routed request is unknown. */
function createStaticWorkerEntrySource(): string {
  return `// Server-only: bundled to dist/worker/index.js, never into the public ${WORKER_WEB_DIRECTORY} assets.
// This application declares no server API, so the Worker serves none.
export default {
  fetch: (): Response =>
    Response.json({ error: { code: 'not_found' } }, { status: 404, headers: { 'cache-control': 'no-store' } }),
};
`;
}
