import type { AppManifest } from '@ankhorage/contracts';
import type {
  DatabaseDataSourceConfig,
  DataEndpointConfig,
  DataOperationConfig,
  InternalRestApiDefinition,
} from '@ankhorage/contracts/data';

import type { WorkerDatabaseApis } from '../../../types/trustedWorkerDatabase.js';

/** The one provider package the Worker binds to its `DATABASE_URL` secret. */
const WORKER_DATABASE_PROVIDER_PACKAGE = '@ankhorage/db-postgres';

/** The one adapter factory of that package the generated Worker entry calls. */
const WORKER_DATABASE_ADAPTER_EXPORT = 'createNeonPostgresAdapter';

/** The one infrastructure database provider whose connection the Worker binds. */
const WORKER_DATABASE_INFRA_PROVIDER = 'neon';

/***
 * Resolve the declared database operations, their data sources and collections from the manifest.
 *
 * The Worker holds exactly one Neon PostgreSQL connection (`DATABASE_URL`) for its target
 * environment, so only a single data source that declares exactly that provider composition is
 * accepted; anything else is rejected instead of being mapped to the same adapter instance.
 */
export function resolveWorkerDatabaseApis(
  manifest: AppManifest,
  targetDatabaseProvider: string | undefined,
): undefined | WorkerDatabaseApis {
  const apis = Object.values(manifest.infra.apis ?? {})
    .filter(isInternalRestApi)
    .map(pruneToDatabaseOperations)
    .filter((api) => Object.keys(api.endpoints).length > 0);
  if (apis.length === 0) return undefined;
  if (targetDatabaseProvider !== WORKER_DATABASE_INFRA_PROVIDER) {
    throw new Error(
      `Database operations require the target environment to declare the "${WORKER_DATABASE_INFRA_PROVIDER}" database provider; found ${targetDatabaseProvider === undefined ? 'none' : `"${targetDatabaseProvider}"`}.`,
    );
  }
  const dataSourceIds = new Set(
    apis.flatMap((api) => Object.values(api.endpoints).flatMap(collectDataSourceIds)),
  );
  if (dataSourceIds.size > 1) {
    throw new Error(
      `The Worker binds one database connection; database operations target ${dataSourceIds.size} data sources (${[...dataSourceIds].join(', ')}).`,
    );
  }
  const declared = Object.entries(manifest.dataSources ?? {});
  const dataSources = Object.fromEntries(
    [...dataSourceIds].map((id) => [id, requireDataSource(declared, id)]),
  );
  return { apis, dataSources };
}

/*** Recognize the executable internal REST definitions. */
function isInternalRestApi(
  api: NonNullable<AppManifest['infra']['apis']>[string],
): api is InternalRestApiDefinition {
  return api.origin === 'internal';
}

/*** Keep only operations the generic database executor serves; owner handlers are never composed in a Worker. */
function pruneToDatabaseOperations(api: InternalRestApiDefinition): InternalRestApiDefinition {
  assertNoDatabaseHandlerDeclarations(api);
  const { handlers: _handlers, ...definition } = api;
  const endpoints = Object.fromEntries(
    Object.entries(api.endpoints)
      .map(([id, endpoint]) => [id, pruneEndpoint(api.id, endpoint)] as const)
      .filter(([, endpoint]) => Object.keys(endpoint.operations).length > 0),
  );
  return { ...definition, endpoints };
}

/*** Reject an owner-handler declaration for a database operation, as the published API contract does. */
function assertNoDatabaseHandlerDeclarations(api: InternalRestApiDefinition): void {
  const databaseIds = new Set(
    Object.values(api.endpoints).flatMap((endpoint) =>
      Object.values(endpoint.operations)
        .filter(isDeclaredDatabaseOperation)
        .map((operation) => operation.id),
    ),
  );
  const conflict = Object.entries(api.handlers ?? {}).find(
    ([key, declaration]) => databaseIds.has(key) || databaseIds.has(declaration.operationId),
  );
  if (conflict !== undefined) {
    throw new Error(
      `Database operation "${conflict[1].operationId}" of API "${api.id}" must not declare a handler.`,
    );
  }
}

/*** Identify an operation the generic database executor serves, with or without a target. */
function isDeclaredDatabaseOperation(operation: DataOperationConfig): boolean {
  return operation.protocol === 'database' || operation.database !== undefined;
}

/*** Keep one endpoint's database operations and reject a database operation without a declared target. */
function pruneEndpoint(apiId: string, endpoint: DataEndpointConfig): DataEndpointConfig {
  const operations = Object.fromEntries(
    Object.entries(endpoint.operations).filter(([, operation]) =>
      isDatabaseOperation(apiId, operation),
    ),
  );
  return { ...endpoint, operations };
}

/*** Identify a database operation and fail early when it declares no collection target. */
function isDatabaseOperation(apiId: string, operation: DataOperationConfig): boolean {
  if (operation.database !== undefined) return true;
  if (operation.protocol === 'database') {
    throw new Error(
      `Database operation "${operation.id}" of API "${apiId}" declares no database target.`,
    );
  }
  return false;
}

/*** Collect the data source ids targeted by one endpoint's database operations. */
function collectDataSourceIds(endpoint: DataEndpointConfig): readonly string[] {
  return Object.values(endpoint.operations).flatMap((operation) =>
    operation.database === undefined ? [] : [operation.database.dataSourceId],
  );
}

/*** Require a declared database data source whose adapter the Worker's provider boundary can bind. */
function requireDataSource(
  declared: readonly (readonly [string, DatabaseDataSourceConfig])[],
  id: string,
): DatabaseDataSourceConfig {
  const dataSource = declared.find(([key]) => key === id)?.[1];
  if (dataSource === undefined) {
    throw new Error(`Database operation targets undeclared data source "${id}".`);
  }
  const { config, exportName, packageName } = dataSource.adapter;
  if (packageName !== WORKER_DATABASE_PROVIDER_PACKAGE) {
    throw new Error(
      `Data source "${id}" declares adapter package ${packageName === undefined ? 'none' : `"${packageName}"`}; the Worker binds only ${WORKER_DATABASE_PROVIDER_PACKAGE}.`,
    );
  }
  if (exportName !== undefined && exportName !== WORKER_DATABASE_ADAPTER_EXPORT) {
    throw new Error(
      `Data source "${id}" declares adapter export "${exportName}"; the Worker binds only ${WORKER_DATABASE_ADAPTER_EXPORT}.`,
    );
  }
  if (config !== undefined) {
    throw new Error(
      `Data source "${id}" declares adapter configuration; the Worker configures its adapter only through DATABASE_URL.`,
    );
  }
  return dataSource;
}
