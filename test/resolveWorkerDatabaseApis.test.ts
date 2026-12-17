import { describe, expect, test } from 'bun:test';

import { resolveWorkerDatabaseApis } from '../src/features/worker-materialization/composition/resolveWorkerDatabaseApis.js';

import { createManifest } from './support/createManifest.js';
import {
  createDatabaseApi,
  createDatabaseApiManifest,
  createDatabaseDataSource,
} from './support/createDatabaseApiManifest.js';

describe('resolveWorkerDatabaseApis', () => {
  test('resolves no database composition without declared database operations', () => {
    expect(resolveWorkerDatabaseApis(createManifest(), undefined)).toBeUndefined();
  });

  test('keeps only database operations with their data source and collections', () => {
    const resolved = resolveWorkerDatabaseApis(createDatabaseApiManifest(), 'neon');

    expect(resolved?.apis).toHaveLength(1);
    const [api] = resolved?.apis ?? [];
    expect(Object.keys(api?.endpoints.notes?.operations ?? {})).toEqual([
      'notes.create',
      'notes.list',
    ]);
    expect(api).not.toHaveProperty('handlers');
    expect(resolved?.dataSources.main?.collections?.notes?.name).toBe('notes');
  });

  test('rejects an operation that targets an undeclared data source', () => {
    const manifest = { ...createDatabaseApiManifest(), dataSources: {} };
    expect(() => resolveWorkerDatabaseApis(manifest, 'neon')).toThrow(
      'undeclared data source "main"',
    );
  });

  test('rejects a data source whose adapter package is not the Worker database provider', () => {
    const manifest = createDatabaseApiManifest({
      dataSource: createDatabaseDataSource({
        id: 'other',
        kind: 'database',
        packageName: '@example/db-other',
      }),
    });
    expect(() => resolveWorkerDatabaseApis(manifest, 'neon')).toThrow('@example/db-other');
  });

  test('rejects a data source without an explicit adapter package instead of defaulting to Neon', () => {
    const manifest = createDatabaseApiManifest({
      dataSource: createDatabaseDataSource({ id: 'postgres', kind: 'database' }),
    });
    expect(() => resolveWorkerDatabaseApis(manifest, 'neon')).toThrow('adapter package none');
  });

  test('rejects adapter configuration and exports the Worker cannot bind', () => {
    const packageName = '@ankhorage/db-postgres';
    const configured = createDatabaseApiManifest({
      dataSource: createDatabaseDataSource({
        id: 'postgres',
        kind: 'database',
        packageName,
        config: { schema: 'other' },
      }),
    });
    expect(() => resolveWorkerDatabaseApis(configured, 'neon')).toThrow('adapter configuration');
    const exported = createDatabaseApiManifest({
      dataSource: createDatabaseDataSource({
        id: 'postgres',
        kind: 'database',
        packageName,
        exportName: 'createOtherAdapter',
      }),
    });
    expect(() => resolveWorkerDatabaseApis(exported, 'neon')).toThrow('createOtherAdapter');
  });

  test('rejects a target environment that does not declare the Neon database provider', () => {
    const manifest = createDatabaseApiManifest();
    expect(() => resolveWorkerDatabaseApis(manifest, undefined)).toThrow('found none');
    expect(() => resolveWorkerDatabaseApis(manifest, 'supabase')).toThrow('"supabase"');
  });

  test('rejects database operations spread over several data sources', () => {
    const api = createDatabaseApi();
    const notes = api.endpoints.notes!;
    const manifest = createDatabaseApiManifest({
      api: {
        ...api,
        endpoints: {
          notes: {
            ...notes,
            operations: {
              ...notes.operations,
              'notes.archive': {
                id: 'notes.archive',
                intent: 'read',
                protocol: 'database',
                method: 'GET',
                database: { dataSourceId: 'archive', collection: 'notes', operations: ['select'] },
              },
            },
          },
        },
      },
    });
    const main = manifest.dataSources?.main;
    expect(() =>
      resolveWorkerDatabaseApis(
        {
          ...manifest,
          dataSources: { ...manifest.dataSources, archive: { ...main!, id: 'archive' } },
        },
        'neon',
      ),
    ).toThrow('one database connection');
  });

  test('rejects an owner-handler declaration for a database operation before pruning', () => {
    const api = createDatabaseApi();
    const manifest = createDatabaseApiManifest({
      api: {
        ...api,
        handlers: {
          ...api.handlers,
          'notes.list': { operationId: 'notes.list', capability: 'notes.list' },
        },
      },
    });
    expect(() => resolveWorkerDatabaseApis(manifest, 'neon')).toThrow(
      'Database operation "notes.list" of API "notes" must not declare a handler',
    );
  });

  test('rejects a database operation without a declared database target', () => {
    const api = createDatabaseApi();
    const manifest = createDatabaseApiManifest({
      api: {
        ...api,
        endpoints: {
          notes: {
            ...api.endpoints.notes!,
            operations: {
              'notes.broken': {
                id: 'notes.broken',
                intent: 'read',
                protocol: 'database',
              },
            },
          },
        },
      },
    });
    expect(() => resolveWorkerDatabaseApis(manifest, 'neon')).toThrow(
      'declares no database target',
    );
  });
});
