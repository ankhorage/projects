import type { AppManifest } from '@ankhorage/contracts';
import type {
  DatabaseDataSourceConfig,
  InternalRestApiDefinition,
} from '@ankhorage/contracts/data';

import { createManifest } from './createManifest.js';

/*** Declare one internal REST API whose operations target a data source collection. */
export function createDatabaseApi(): InternalRestApiDefinition {
  return {
    id: 'notes',
    origin: 'internal',
    protocol: 'rest',
    basePath: '/api/notes',
    endpoints: {
      notes: {
        id: 'notes',
        kind: 'database',
        path: '/notes',
        operations: {
          'notes.create': {
            id: 'notes.create',
            intent: 'create',
            protocol: 'database',
            method: 'POST',
            database: { dataSourceId: 'main', collection: 'notes', operations: ['insert'] },
          },
          'notes.list': {
            id: 'notes.list',
            intent: 'read',
            protocol: 'database',
            method: 'GET',
            database: { dataSourceId: 'main', collection: 'notes', operations: ['select'] },
          },
          'notes.custom': {
            id: 'notes.custom',
            intent: 'action',
            protocol: 'http',
            method: 'POST',
          },
        },
      },
    },
    handlers: { 'notes.custom': { operationId: 'notes.custom', capability: 'notes.custom' } },
  };
}

/*** Declare the database data source and its collections for the internal API. */
export function createDatabaseDataSource(
  adapter: DatabaseDataSourceConfig['adapter'] = {
    id: 'postgres',
    kind: 'database',
    packageName: '@ankhorage/db-postgres',
  },
): DatabaseDataSourceConfig {
  return {
    id: 'main',
    kind: 'database',
    adapter,
    endpoints: {},
    collections: {
      notes: {
        name: 'notes',
        primaryKey: 'id',
        fields: [
          { name: 'id', type: 'text', required: true },
          { name: 'title', type: 'text', required: true },
        ],
      },
    },
  };
}

/*** Create a manifest declaring a data source and an internal database API. */
export function createDatabaseApiManifest(
  overrides: Readonly<{
    api?: InternalRestApiDefinition;
    dataSource?: DatabaseDataSourceConfig;
  }> = {},
): AppManifest {
  const base = createManifest();
  return {
    ...base,
    dataSources: { main: overrides.dataSource ?? createDatabaseDataSource() },
    infra: { ...base.infra, apis: { notes: overrides.api ?? createDatabaseApi() } },
  };
}
