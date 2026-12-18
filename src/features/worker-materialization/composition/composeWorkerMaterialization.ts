import { APP_ENVIRONMENT_IDS, type AppEnvironmentId, type AppManifest } from '@ankhorage/contracts';

import {
  WORKER_BUILT_ENTRY,
  WORKER_ENTRY_SOURCE_PATH,
  WORKER_WEB_DIRECTORY,
} from '../constants/worker.js';

import { createWorkerMaterializationFile } from './createWorkerMaterializationFile.js';
import { resolveWorkerDatabaseApis } from './resolveWorkerDatabaseApis.js';

/*** One generated file emitted by the Worker generator. */
interface WorkerMaterializationFile {
  readonly relativePath: string;
  readonly source: string;
}

/*** Generated Worker sources plus the package.json additions that build them. */
interface WorkerMaterialization {
  readonly dependencies: Readonly<Record<string, string>>;
  readonly files: readonly WorkerMaterializationFile[];
  readonly scripts: Readonly<Record<string, string>>;
}

const WORKER_DEPENDENCIES = {
  '@ankhorage/auth': '^0.3.0',
  '@ankhorage/auth-neon': '^0.2.0',
  '@ankhorage/db-postgres': '^0.3.1',
  '@ankhorage/projects': '^1.3.1',
} as const;

const WORKER_SCRIPTS = {
  'build:web': `expo export --platform web --output-dir ${WORKER_WEB_DIRECTORY}`,
  'build:worker': `bun build ${WORKER_ENTRY_SOURCE_PATH} --outfile ${WORKER_BUILT_ENTRY} --target browser --format esm`,
  build: 'bun run build:web && bun run build:worker',
} as const;

const ZEFIX_OPERATIONS = ['company.search', 'company.get-by-uid', 'legal-form.list'] as const;
const LINDAS_ZEFIX_API_ID = 'lindas-zefix';
const LINDAS_ZEFIX_DISCOVERY_ENDPOINT_ID = 'company-discovery';
const LINDAS_ZEFIX_DISCOVERY_OPERATION_ID = 'company.discover';

/*** Add the Worker entry and build scripts to a generated package when the target environment runs on Workers. */
export function applyWorkerMaterialization(
  manifest: AppManifest,
  projectId: string,
  packageSource: string,
  targetEnvironment: string | undefined,
): Readonly<{ files: readonly WorkerMaterializationFile[]; packageSource: string }> {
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
): undefined | WorkerMaterialization {
  if (targetEnvironment === undefined) return undefined;
  const target = resolveTargetEnvironment(manifest, targetEnvironment);
  if (target.deployment.runtime.provider !== 'workers') return undefined;
  const scripts = createWorkerScripts(target.auth?.provider);
  // The trusted handler is composed only for declared Zefix operations or declared database operations.
  const operations = resolveExternalOperations(manifest);
  const database = resolveWorkerDatabaseApis(manifest, target.database?.provider);
  if (Object.keys(operations).length === 0 && database === undefined) {
    return { files: [createWorkerMaterializationFile()], dependencies: {}, scripts };
  }
  return {
    files: [
      createWorkerMaterializationFile({
        appId: manifest.metadata.slug,
        projectId,
        environment: targetEnvironment,
        operations,
        ...(database === undefined ? {} : { database }),
      }),
    ],
    dependencies: WORKER_DEPENDENCIES,
    scripts,
  };
}

/** Resolve the declared target through the shared application-environment contract. */
function resolveTargetEnvironment(manifest: AppManifest, targetEnvironment: string) {
  if (!isAppEnvironmentId(targetEnvironment)) {
    throw new Error(`Target environment "${targetEnvironment}" is not declared in the manifest.`);
  }
  const target = Object.entries(manifest.infra.environments).find(
    ([environment]) => environment === targetEnvironment,
  )?.[1];
  if (target === undefined) {
    throw new Error(`Target environment "${targetEnvironment}" is not declared in the manifest.`);
  }
  return target;
}

/** Recognize only application environments declared by the portable contracts package. */
function isAppEnvironmentId(value: string): value is AppEnvironmentId {
  return APP_ENVIRONMENT_IDS.some((environment) => environment === value);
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
function resolveExternalOperations(manifest: AppManifest): Readonly<Record<string, string>> {
  return {
    ...Object.fromEntries(
      resolveZefixOperations(manifest).map((operation) => [operation, operation]),
    ),
    ...resolveLindasZefixOperations(manifest),
  };
}

/** Collect the declared Zefix operations the trusted host can execute with server-side credentials. */
function resolveZefixOperations(manifest: AppManifest): readonly string[] {
  const declared = new Set(
    Object.values(manifest.infra.apis?.zefix?.endpoints ?? {}).flatMap((endpoint) =>
      Object.values(endpoint.operations).map((operation) => operation.id),
    ),
  );
  return ZEFIX_OPERATIONS.filter((operation) => declared.has(operation));
}

/** Collect the one declared, public LINDAS discovery operation with its explicit external identity. */
function resolveLindasZefixOperations(manifest: AppManifest): Readonly<Record<string, string>> {
  const api = Object.entries(manifest.infra.apis ?? {}).find(
    ([id]) => id === LINDAS_ZEFIX_API_ID,
  )?.[1];
  const endpoint = Object.entries(api?.endpoints ?? {}).find(
    ([id]) => id === LINDAS_ZEFIX_DISCOVERY_ENDPOINT_ID,
  )?.[1];
  const operation = Object.entries(endpoint?.operations ?? {}).find(
    ([id]) => id === LINDAS_ZEFIX_DISCOVERY_OPERATION_ID,
  )?.[1];
  return operation?.intent === 'read' && operation.method === 'POST'
    ? Object.fromEntries([
        [
          LINDAS_ZEFIX_DISCOVERY_OPERATION_ID,
          `${LINDAS_ZEFIX_API_ID}.${LINDAS_ZEFIX_DISCOVERY_OPERATION_ID}`,
        ],
      ])
    : {};
}

/*** Render the thin Worker module: bindings are resolved server-side by the shared host. */
