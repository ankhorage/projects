import { describe, expect, test } from 'bun:test';

import { resolveWorkerDatabaseApis } from '../src/features/worker-materialization/composition/resolveWorkerDatabaseApis.js';
import { createTrustedZefixWorkerEntry } from '../src/worker/index.js';

import { createDatabaseApiManifest } from './support/createDatabaseApiManifest.js';
import { createMemoryDbAdapter } from './support/createMemoryDbAdapter.js';

const ENV = { ANKH_AUTH_ALLOWED_SUBJECTS: 'user-a, user-b' };
const ROUTE = 'https://app.example/api/notes/notes';

/*** Compose the production Worker entry over an in-memory database with an observable budget. */
function createEntry(probe: { reserved: number }) {
  return createTrustedZefixWorkerEntry({
    appId: 'notes',
    projectId: 'notes-project',
    environment: 'production',
    operations: {},
    database: {
      ...resolveWorkerDatabaseApis(createDatabaseApiManifest(), 'neon')!,
      createAdapter: () => ({ ...createMemoryDbAdapter(), close: () => Promise.resolve() }),
    },
    createCallerAuthentication: () => ({
      authenticateCaller: ({ credential }) =>
        Promise.resolve(
          credential === 'session'
            ? { status: 'authenticated', caller: { id: 'user-a' } }
            : { status: 'invalid_credential' },
        ),
    }),
    createRequestBudget: () => ({
      ensureSchemaAsync: () => Promise.resolve(),
      close: () => Promise.resolve(),
      reserveAsync: () => {
        probe.reserved += 1;
        return Promise.resolve({
          signal: new AbortController().signal,
          releaseAsync: () => Promise.resolve(),
        });
      },
    }),
  });
}

const AUTHORIZED = { authorization: 'Bearer session' };

describe('createTrustedZefixWorkerEntry database REST routes', () => {
  test('serves the declared route exactly as the generated client addresses it', async () => {
    const probe = { reserved: 0 };
    const response = await createEntry(probe).fetch(
      new Request(ROUTE, { headers: AUTHORIZED }),
      ENV,
    );
    expect(response.status).toBe(200);
    expect(probe.reserved).toBe(0);
  });

  test('serves more than ten parallel operations without spending the provider budget', async () => {
    const probe = { reserved: 0 };
    const entry = createEntry(probe);
    const responses = await Promise.all(
      Array.from({ length: 12 }, () =>
        entry.fetch(new Request(ROUTE, { headers: AUTHORIZED }), ENV),
      ),
    );
    expect(responses.map(({ status }) => status)).toEqual(Array.from({ length: 12 }, () => 200));
    expect(probe.reserved).toBe(0);
  });

  test('keeps authentication in front of the route', async () => {
    const probe = { reserved: 0 };
    expect((await createEntry(probe).fetch(new Request(ROUTE), ENV)).status).toBe(401);
    expect(probe.reserved).toBe(0);
  });

  test('rejects a body that is not JSON or exceeds the broker limit', async () => {
    const probe = { reserved: 0 };
    for (const body of ['{', JSON.stringify({ title: 'x'.repeat(1_048_576) })]) {
      const request = new Request(ROUTE, { method: 'POST', headers: AUTHORIZED, body });
      expect((await createEntry(probe).fetch(request, ENV)).status).toBe(400);
    }
    expect(probe.reserved).toBe(0);
  });
});
