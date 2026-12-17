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
    expect(resolveWorkerDatabaseApis(createManifest())).toBeUndefined();
  });

  test('keeps only database operations with their data source and collections', () => {
    const resolved = resolveWorkerDatabaseApis(createDatabaseApiManifest());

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
    expect(() => resolveWorkerDatabaseApis(manifest)).toThrow('undeclared data source "main"');
  });

  test('rejects a data source whose adapter package is not the Worker database provider', () => {
    const manifest = createDatabaseApiManifest({
      dataSource: createDatabaseDataSource({
        id: 'other',
        kind: 'database',
        packageName: '@example/db-other',
      }),
    });
    expect(() => resolveWorkerDatabaseApis(manifest)).toThrow('@example/db-other');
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
    expect(() => resolveWorkerDatabaseApis(manifest)).toThrow('declares no database target');
  });
});
