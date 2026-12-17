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

/*** Resolve the declared database operations, their data sources and collections from the manifest. */
export function resolveWorkerDatabaseApis(manifest: AppManifest): undefined | WorkerDatabaseApis {
  const apis = Object.values(manifest.infra.apis ?? {})
    .filter(isInternalRestApi)
    .map(pruneToDatabaseOperations)
    .filter((api) => Object.keys(api.endpoints).length > 0);
  if (apis.length === 0) return undefined;
  const dataSourceIds = new Set(
    apis.flatMap((api) => Object.values(api.endpoints).flatMap(collectDataSourceIds)),
  );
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
  const { handlers: _handlers, ...definition } = api;
  const endpoints = Object.fromEntries(
    Object.entries(api.endpoints)
      .map(([id, endpoint]) => [id, pruneEndpoint(api.id, endpoint)] as const)
      .filter(([, endpoint]) => Object.keys(endpoint.operations).length > 0),
  );
  return { ...definition, endpoints };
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
  const { packageName } = dataSource.adapter;
  if (packageName !== undefined && packageName !== WORKER_DATABASE_PROVIDER_PACKAGE) {
    throw new Error(
      `Data source "${id}" declares adapter package "${packageName}"; the Worker binds only ${WORKER_DATABASE_PROVIDER_PACKAGE}.`,
    );
  }
  return dataSource;
}
