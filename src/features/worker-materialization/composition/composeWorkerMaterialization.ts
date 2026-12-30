import { APP_ENVIRONMENT_IDS, type AppEnvironmentId, type AppManifest } from '@ankhorage/contracts';

import {
  LOCAL_HOST_DATABASE_SOURCE_PATH,
  LOCAL_HOST_ENTRY_SOURCE_PATH,
  WORKER_BUILT_ENTRY,
  WORKER_ENTRY_SOURCE_PATH,
  WORKER_WEB_DIRECTORY,
} from '../constants/worker.js';

import {
  createLocalHostMaterializationFile,
  createWorkerDatabaseMaterializationFile,
  createWorkerMaterializationFile,
} from './createWorkerMaterializationFile.js';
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
  '@ankhorage/db-postgres': '^0.4.0',
  '@ankhorage/projects': '^2.19.3',
} as const;

const WORKER_SCRIPTS = {
  'build:web': `expo export --platform web --output-dir ${WORKER_WEB_DIRECTORY}`,
  'build:worker': `bun build ${WORKER_ENTRY_SOURCE_PATH} --outfile ${WORKER_BUILT_ENTRY} --target browser --format esm`,
  build: 'bun run build:web && bun run build:worker',
} as const;

const ZEFIX_OPERATIONS = ['company.search', 'company.get-by-uid', 'legal-form.list'] as const;
const LINDAS_ZEFIX_API_ID = 'lindas-zefix';
const LINDAS_ZEFIX_DISCOVERY_ENDPOINT_ID = 'company-discovery';
const LINDAS_ZEFIX_OPERATION_IDS = [
  'company.discover',
  'company.search-by-text',
  'company.search-by-uid',
] as const;

const LOCAL_HOST_DEPENDENCIES = {
  ...WORKER_DEPENDENCIES,
  '@ankhorage/projects': '^2.18.0',
} as const;

const LOCAL_HOST_SCRIPTS = {
  'trusted-host:server': `bun ${LOCAL_HOST_ENTRY_SOURCE_PATH}`,
} as const;

/*** Add the trusted host of the target environment to a generated package: a Worker or a Minikube server. */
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

/*** Generate the trusted host that the runtime provider of the target environment needs. */
function composeWorkerMaterialization(
  manifest: AppManifest,
  projectId: string,
  targetEnvironment: string | undefined,
): undefined | WorkerMaterialization {
  if (targetEnvironment === undefined) return undefined;
  const target = resolveTargetEnvironment(manifest, targetEnvironment);
  if (target.deployment.runtime.provider === 'minikube') {
    return composeLocalHostMaterialization(manifest, projectId, targetEnvironment);
  }
  if (target.deployment.runtime.provider !== 'workers') return undefined;
  const scripts = createWorkerScripts(target.auth?.provider);
  // The trusted handler is composed only for declared Zefix operations or declared database operations.
  const operations = resolveExternalOperations(manifest);
  const database = resolveWorkerDatabaseApis(manifest, target.database?.provider);
  if (Object.keys(operations).length === 0 && database === undefined) {
    return { files: [createWorkerMaterializationFile()], dependencies: {}, scripts };
  }
  if (target.auth?.provider === 'cognito') {
    throw new Error(
      'Trusted Worker materialization does not support the "cognito" authentication provider.',
    );
  }
  return {
    files: [
      createWorkerMaterializationFile(
        createWorkerEntryInput(manifest, projectId, targetEnvironment, operations, database),
      ),
      ...(database === undefined ? [] : [createWorkerDatabaseMaterializationFile(database)]),
    ],
    dependencies: WORKER_DEPENDENCIES,
    scripts,
  };
}

/***
 * Generate the Minikube server for declared trusted operations. It verifies Neon Auth sessions, so a
 * target with another Auth provider, or without Auth, gets none.
 */
function composeLocalHostMaterialization(
  manifest: AppManifest,
  projectId: string,
  targetEnvironment: string,
): undefined | WorkerMaterialization {
  const target = resolveTargetEnvironment(manifest, targetEnvironment);
  if (target.auth?.provider !== 'neon') return undefined;
  const operations = resolveExternalOperations(manifest);
  const database = resolveWorkerDatabaseApis(manifest, target.database?.provider);
  if (Object.keys(operations).length === 0 && database === undefined) return undefined;
  return {
    files: [
      createLocalHostMaterializationFile(
        createWorkerEntryInput(manifest, projectId, targetEnvironment, operations, database),
      ),
      ...(database === undefined
        ? []
        : [createWorkerDatabaseMaterializationFile(database, LOCAL_HOST_DATABASE_SOURCE_PATH)]),
    ],
    dependencies: LOCAL_HOST_DEPENDENCIES,
    scripts: LOCAL_HOST_SCRIPTS,
  };
}

/*** Collect the host input of the target environment, including its declared request budget. */
function createWorkerEntryInput(
  manifest: AppManifest,
  projectId: string,
  targetEnvironment: string,
  operations: Readonly<Record<string, string>>,
  database: ReturnType<typeof resolveWorkerDatabaseApis>,
): Parameters<typeof createLocalHostMaterializationFile>[0] {
  const { requestBudget } = resolveTargetEnvironment(manifest, targetEnvironment);
  return {
    appId: manifest.metadata.slug,
    projectId,
    environment: targetEnvironment,
    operations,
    ...(requestBudget === undefined ? {} : { requestBudget }),
    ...(database === undefined ? {} : { database }),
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
    devDependencies?: Readonly<Record<string, string>>;
    scripts?: Readonly<Record<string, string>>;
  }>;
  return `${JSON.stringify(
    sortPackageJson({
      ...packageJson,
      dependencies: sortPackageMap({ ...packageJson.dependencies, ...worker.dependencies }),
      ...(packageJson.devDependencies === undefined
        ? {}
        : { devDependencies: sortPackageMap(packageJson.devDependencies) }),
      scripts: sortPackageMap({ ...packageJson.scripts, ...worker.scripts }),
    }),
    null,
    2,
  )}\n`;
}

const PACKAGE_ROOT_KEY_ORDER = [
  'name',
  'version',
  'description',
  'keywords',
  'license',
  'author',
  'homepage',
  'repository',
  'bugs',
  'private',
  'type',
  'engines',
  'packageManager',
  'publishConfig',
  'sideEffects',
  'main',
  'module',
  'types',
  'exports',
  'imports',
  'bin',
  'files',
  'ankh',
  'scripts',
  'dependencies',
  'peerDependencies',
  'peerDependenciesMeta',
  'optionalDependencies',
  'devDependencies',
  'overrides',
  'resolutions',
] as const;

/*** Order final generated package fields and dependency maps by the managed package-manifest contract. */
function sortPackageJson(
  packageJson: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  const knownKeys = new Set<string>(PACKAGE_ROOT_KEY_ORDER);
  const entries = Object.entries(packageJson);
  return Object.fromEntries([
    ...PACKAGE_ROOT_KEY_ORDER.flatMap((key) => entries.filter(([candidate]) => candidate === key)),
    ...entries.filter(([key]) => !knownKeys.has(key)),
  ]);
}

/*** Sort one generated package map with the managed natural ascending key order. */
function sortPackageMap(
  values: Readonly<Record<string, string>>,
): Readonly<Record<string, string>> {
  return Object.fromEntries(
    Object.entries(values).sort(([left], [right]) =>
      left.localeCompare(right, undefined, { numeric: true }),
    ),
  );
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

/** Collect the declared, public LINDAS operations with their explicit external identities. */
function resolveLindasZefixOperations(manifest: AppManifest): Readonly<Record<string, string>> {
  const api = Object.entries(manifest.infra.apis ?? {}).find(
    ([id]) => id === LINDAS_ZEFIX_API_ID,
  )?.[1];
  const endpoint = Object.entries(api?.endpoints ?? {}).find(
    ([id]) => id === LINDAS_ZEFIX_DISCOVERY_ENDPOINT_ID,
  )?.[1];
  const declared = Object.entries(endpoint?.operations ?? {});
  return Object.fromEntries(
    LINDAS_ZEFIX_OPERATION_IDS.filter((operationId) =>
      declared.some(
        ([id, operation]) =>
          id === operationId && operation.intent === 'read' && operation.method === 'POST',
      ),
    ).map((operationId) => [operationId, `${LINDAS_ZEFIX_API_ID}.${operationId}`]),
  );
}

/*** Render the thin Worker module: bindings are resolved server-side by the shared host. */
