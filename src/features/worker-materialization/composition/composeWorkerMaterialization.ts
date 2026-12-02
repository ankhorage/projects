import type { AppManifest } from '@ankhorage/contracts';

/*** One generated file emitted by the Worker generator. */
interface WorkerMaterializationFile {
  readonly relativePath: string;
  readonly source: string;
}

/*** Generated Worker sources plus the package.json additions that build them. */
interface WorkerMaterialization {
  readonly files: readonly WorkerMaterializationFile[];
  readonly dependencies: Readonly<Record<string, string>>;
  readonly scripts: Readonly<Record<string, string>>;
}

/** Built Worker module uploaded by the Workers adapter; server code never lives in the asset directory. */
const WORKER_ENTRY_SOURCE_PATH = 'src/worker/index.ts';
const WORKER_BUILT_ENTRY = 'dist/worker/index.js';
/** Public static assets uploaded beside the Worker. */
const WORKER_WEB_DIRECTORY = 'dist/web';

/** Maximum requests per budget key admitted by the generated Worker. */
const WORKER_REQUEST_LIMIT = 10;

const WORKER_DEPENDENCIES = {
  '@ankhorage/auth': '^0.3.0',
  '@ankhorage/auth-neon': '^0.1.0',
  '@ankhorage/db-postgres': '^0.2.0',
  '@ankhorage/projects': '^0.8.0',
} as const;

const WORKER_SCRIPTS = {
  'build:web': `expo export --platform web --output-dir ${WORKER_WEB_DIRECTORY}`,
  'build:worker': `bun build ${WORKER_ENTRY_SOURCE_PATH} --outfile ${WORKER_BUILT_ENTRY} --target browser --format esm`,
  build: 'bun run build:web && bun run build:worker',
} as const;

const ZEFIX_OPERATIONS = ['company.search', 'company.get-by-uid'] as const;

/*** Add the Worker entry and build scripts to a generated package when the manifest deploys to Workers. */
export function applyWorkerMaterialization(
  manifest: AppManifest,
  projectId: string,
  packageSource: string,
): Readonly<{ packageSource: string; files: readonly WorkerMaterializationFile[] }> {
  const worker = composeWorkerMaterialization(manifest, projectId);
  return worker === undefined
    ? { packageSource, files: [] }
    : { packageSource: composeWorkerPackageSource(packageSource, worker), files: worker.files };
}

/*** Generate the Worker entry and build scripts for a manifest that deploys to Cloudflare Workers. */
function composeWorkerMaterialization(
  manifest: AppManifest,
  projectId: string,
): WorkerMaterialization | undefined {
  const environment = resolveWorkersEnvironment(manifest);
  if (environment === undefined) return undefined;
  const operations = resolveZefixOperations(manifest);
  if (operations.length === 0) {
    throw new Error(
      'Workers deployment requires the Zefix API: the generated Worker host serves only trusted Zefix operations.',
    );
  }
  return {
    files: [
      {
        relativePath: WORKER_ENTRY_SOURCE_PATH,
        source: createWorkerEntrySource({
          appId: manifest.metadata.slug,
          projectId,
          environment,
          operations,
        }),
      },
    ],
    dependencies: WORKER_DEPENDENCIES,
    scripts: WORKER_SCRIPTS,
  };
}

/*** Add the Worker dependencies and build scripts to the generated application's package.json. */
function composeWorkerPackageSource(packageSource: string, worker: WorkerMaterialization): string {
  const packageJson = JSON.parse(packageSource) as Readonly<{
    dependencies?: Readonly<Record<string, string>>;
    scripts?: Readonly<Record<string, string>>;
  }>;
  return `${JSON.stringify(
    {
      ...packageJson,
      dependencies: { ...packageJson.dependencies, ...worker.dependencies },
      scripts: { ...packageJson.scripts, ...worker.scripts },
    },
    null,
    2,
  )}\n`;
}

/*** Find the environment whose runtime is Cloudflare Workers. */
function resolveWorkersEnvironment(manifest: AppManifest): string | undefined {
  return Object.entries(manifest.infra.environments).find(
    ([, environment]) => environment.deployment.runtime.provider === 'workers',
  )?.[0];
}

/*** Collect the declared Zefix operations the trusted host can execute. */
function resolveZefixOperations(manifest: AppManifest): readonly string[] {
  const declared = new Set(
    Object.values(manifest.infra.apis?.zefix?.endpoints ?? {}).flatMap((endpoint) =>
      Object.values(endpoint.operations).map((operation) => operation.id),
    ),
  );
  return ZEFIX_OPERATIONS.filter((operation) => declared.has(operation));
}

/*** Render the thin Worker module: bindings are resolved server-side by the shared host. */
function createWorkerEntrySource(
  input: Readonly<{
    appId: string;
    projectId: string;
    environment: string;
    operations: readonly string[];
  }>,
): string {
  const operations = Object.fromEntries(
    input.operations.map((operation) => [operation, operation]),
  );
  return `import { createNeonServerCallerAuthenticationPort } from '@ankhorage/auth-neon';
import { createNeonPostgresRequestBudget } from '@ankhorage/db-postgres';
import { createTrustedZefixWorkerEntry } from '@ankhorage/projects/worker';

// Server-only: bundled to ${WORKER_BUILT_ENTRY}, never into the public ${WORKER_WEB_DIRECTORY} assets.
// DATABASE_URL, ZEFIX_CREDENTIALS and ANKH_AUTH_ALLOWED_SUBJECTS are Worker secret bindings;
// NEON_AUTH_BASE_URL and NEON_AUTH_JWKS_URL are bound from the provisioned Neon Auth outputs.
export default createTrustedZefixWorkerEntry({
  appId: ${JSON.stringify(input.appId)},
  projectId: ${JSON.stringify(input.projectId)},
  environment: ${JSON.stringify(input.environment)},
  operations: ${JSON.stringify(operations)},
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
