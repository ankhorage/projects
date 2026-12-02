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

/*** Add the Worker entry and build scripts to a generated package when the target environment runs on Workers. */
export function applyWorkerMaterialization(
  manifest: AppManifest,
  projectId: string,
  packageSource: string,
  targetEnvironment: string | undefined,
): Readonly<{ packageSource: string; files: readonly WorkerMaterializationFile[] }> {
  const worker = composeWorkerMaterialization(manifest, projectId, targetEnvironment);
  return worker === undefined
    ? { packageSource, files: [] }
    : { packageSource: composeWorkerPackageSource(packageSource, worker), files: worker.files };
}

/*** Generate the Worker entry and build scripts when the target environment deploys to Cloudflare Workers. */
function composeWorkerMaterialization(
  manifest: AppManifest,
  projectId: string,
  targetEnvironment: string | undefined,
): WorkerMaterialization | undefined {
  if (targetEnvironment === undefined) return undefined;
  const target = manifest.infra.environments[targetEnvironment];
  if (target === undefined) {
    throw new Error(`Target environment "${targetEnvironment}" is not declared in the manifest.`);
  }
  if (target.deployment.runtime.provider !== 'workers') return undefined;
  const scripts = createWorkerScripts(target.auth?.provider);
  // The trusted Zefix handler is composed only when the manifest declares the corresponding API.
  const operations = resolveZefixOperations(manifest);
  return operations.length === 0
    ? {
        files: [
          { relativePath: WORKER_ENTRY_SOURCE_PATH, source: createStaticWorkerEntrySource() },
        ],
        dependencies: {},
        scripts,
      }
    : {
        files: [
          {
            relativePath: WORKER_ENTRY_SOURCE_PATH,
            source: createWorkerEntrySource({
              appId: manifest.metadata.slug,
              projectId,
              environment: targetEnvironment,
              operations,
            }),
          },
        ],
        dependencies: WORKER_DEPENDENCIES,
        scripts,
      };
}

/*** Map the selected Neon Auth public output into Expo's public build environment only for Neon Auth builds. */
function createWorkerScripts(authProvider: string | undefined): WorkerMaterialization['scripts'] {
  return authProvider === 'neon'
    ? {
        ...WORKER_SCRIPTS,
        'build:web': `EXPO_PUBLIC_NEON_AUTH_URL="$NEON_AUTH_BASE_URL" ${WORKER_SCRIPTS['build:web']}`,
      }
    : WORKER_SCRIPTS;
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

/*** Render the Worker module for an application without server APIs: every Worker-routed request is unknown. */
function createStaticWorkerEntrySource(): string {
  return `// Server-only: bundled to ${WORKER_BUILT_ENTRY}, never into the public ${WORKER_WEB_DIRECTORY} assets.
// This application declares no server API, so the Worker serves none.
export default {
  fetch: (): Response =>
    Response.json({ error: { code: 'not_found' } }, { status: 404, headers: { 'cache-control': 'no-store' } }),
};
`;
}
