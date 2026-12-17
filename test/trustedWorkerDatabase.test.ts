import { describe, expect, test } from 'bun:test';

import {
  createTrustedZefixWorkerEntry,
  type TrustedWorkerDatabaseAdapter,
  type TrustedZefixWorkerEnvironment,
} from '../src/worker/index.js';

import { resolveWorkerDatabaseApis } from '../src/features/worker-materialization/composition/resolveWorkerDatabaseApis.js';

import {
  createDatabaseApi,
  createDatabaseApiManifest,
} from './support/createDatabaseApiManifest.js';
import { createMemoryDbAdapter } from './support/createMemoryDbAdapter.js';

// The Worker composes exactly what materialization resolves from the manifest.
const resolved = resolveWorkerDatabaseApis(createDatabaseApiManifest(), 'neon');

const ENV: TrustedZefixWorkerEnvironment = { ANKH_AUTH_ALLOWED_SUBJECTS: 'user-a, user-b' };

interface Probe {
  adapters: number;
  closed: number;
  reserved: number;
}

const call = (operationId: string, input: unknown = {}, token: null | string = 'valid') =>
  new Request(`https://app.example/api/runtime/external/notes/notes/${operationId}`, {
    method: 'POST',
    headers: token === null ? {} : { authorization: `Bearer ${token}` },
    body: JSON.stringify({ input }),
  });

/*** Build a Worker entry whose database adapter and budget are observable and in-memory. */
function createEntry(
  probe: Probe,
  options: {
    failAdapter?: boolean;
    operations?: Record<string, 'company.search'>;
    resolved?: typeof resolved;
    subject?: string;
  } = {},
) {
  const database = options.resolved ?? resolved;
  const adapter = createMemoryDbAdapter();
  return createTrustedZefixWorkerEntry({
    appId: 'notes-app',
    projectId: 'notes-project',
    environment: 'production',
    operations: options.operations ?? {},
    database: {
      apis: database?.apis ?? [],
      dataSources: database?.dataSources ?? {},
      createAdapter: (): TrustedWorkerDatabaseAdapter => {
        if (options.failAdapter === true) throw new Error('no database binding');
        probe.adapters += 1;
        return {
          ...adapter,
          insert: adapter.insert.bind(adapter),
          select: adapter.select.bind(adapter),
          findById: adapter.findById.bind(adapter),
          update: adapter.update.bind(adapter),
          delete: adapter.delete.bind(adapter),
          close: () => {
            probe.closed += 1;
            return Promise.resolve();
          },
        };
      },
    },
    createCallerAuthentication: () => ({
      authenticateCaller: ({ credential }) =>
        Promise.resolve(
          credential === 'valid'
            ? { status: 'authenticated', caller: { id: options.subject ?? 'user-a' } }
            : { status: 'invalid_credential' },
        ),
    }),
    createRequestBudget: () => ({
      ensureSchemaAsync: () => Promise.resolve(),
      reserveAsync: () => {
        probe.reserved += 1;
        return Promise.resolve({
          signal: new AbortController().signal,
          releaseAsync: () => Promise.resolve(),
        });
      },
      close: () => Promise.resolve(),
    }),
  });
}

describe('Worker database operations', () => {
  test('executes declared database operations generically through the authenticated Worker transport', async () => {
    const probe: Probe = { adapters: 0, closed: 0, reserved: 0 };
    const entry = createEntry(probe);

    const created = await entry.fetch(
      call('notes.create', { body: { id: 'n1', title: 'First' } }),
      ENV,
    );
    expect(created.status).toBe(201);
    expect(probe).toEqual({ adapters: 1, closed: 1, reserved: 1 });
    expect(created.headers.get('cache-control')).toBe('no-store');
  });

  test('reads back through the configured adapter and closes it with every request', async () => {
    const probe: Probe = { adapters: 0, closed: 0, reserved: 0 };
    const entry = createEntry(probe);
    await entry.fetch(call('notes.create', { body: { id: 'n1', title: 'First' } }), ENV);
    const listed = await entry.fetch(call('notes.list'), ENV);
    expect(listed.status).toBe(200);
    expect(JSON.stringify(await listed.json())).toContain('First');
    expect(probe).toEqual({ adapters: 2, closed: 2, reserved: 2 });
  });

  test('denies unauthenticated and non-allow-listed callers before any database access', async () => {
    const probe: Probe = { adapters: 0, closed: 0, reserved: 0 };
    expect((await createEntry(probe).fetch(call('notes.list', {}, null), ENV)).status).toBe(401);
    expect(
      (await createEntry(probe, { subject: 'user-x' }).fetch(call('notes.list'), ENV)).status,
    ).toBe(403);
    expect(probe.reserved).toBe(0);
  });

  test('never serves non-database operations or ids outside the declared endpoint', async () => {
    const probe: Probe = { adapters: 0, closed: 0, reserved: 0 };
    const entry = createEntry(probe);
    expect((await entry.fetch(call('notes.custom'), ENV)).status).toBe(404);
    const foreign = new Request('https://app.example/api/runtime/external/notes/other/notes.list', {
      method: 'POST',
      headers: { authorization: 'Bearer valid' },
      body: JSON.stringify({ input: {} }),
    });
    expect((await entry.fetch(foreign, ENV)).status).toBe(404);
    expect(probe.reserved).toBe(0);
  });

  test('rejects caller input that is not params, query or body', async () => {
    const probe: Probe = { adapters: 0, closed: 0, reserved: 0 };
    const response = await createEntry(probe).fetch(call('notes.list', { table: 'secrets' }), ENV);
    expect(response.status).toBe(400);
  });

  test('is unavailable when the database adapter cannot be created', async () => {
    const probe: Probe = { adapters: 0, closed: 0, reserved: 0 };
    const response = await createEntry(probe, { failAdapter: true }).fetch(call('notes.list'), ENV);
    expect(response.status).toBe(503);
    expect(probe.reserved).toBe(0);
  });

  test('does not let a same-named Zefix operation block a database operation of another API', async () => {
    const api = createDatabaseApi();
    const notes = api.endpoints.notes!;
    const sameName = resolveWorkerDatabaseApis(
      createDatabaseApiManifest({
        api: {
          ...api,
          endpoints: {
            notes: {
              ...notes,
              operations: {
                ...notes.operations,
                'company.search': {
                  id: 'company.search',
                  intent: 'read',
                  protocol: 'database',
                  method: 'GET',
                  database: { dataSourceId: 'main', collection: 'notes', operations: ['select'] },
                },
              },
            },
          },
        },
      }),
      'neon',
    );
    const probe: Probe = { adapters: 0, closed: 0, reserved: 0 };
    const entry = createEntry(probe, {
      operations: { 'company.search': 'company.search' },
      resolved: sameName,
    });

    expect((await entry.fetch(call('company.search'), ENV)).status).toBe(200);
    expect(probe.reserved).toBe(1);
    const zefixIdentity = new Request(
      'https://app.example/api/runtime/external/other/company-search/company.search',
      {
        method: 'POST',
        headers: { authorization: 'Bearer valid' },
        body: JSON.stringify({ input: {} }),
      },
    );
    expect((await entry.fetch(zefixIdentity, ENV)).status).toBe(404);
  });

  test('rejects a database composition with several data sources', () => {
    const probe: Probe = { adapters: 0, closed: 0, reserved: 0 };
    const main = resolved?.dataSources.main;
    expect(() =>
      createEntry(probe, {
        resolved: {
          apis: resolved?.apis ?? [],
          dataSources: { main: main!, archive: { ...main!, id: 'archive' } },
        },
      }),
    ).toThrow('exactly one data source');
  });
});
