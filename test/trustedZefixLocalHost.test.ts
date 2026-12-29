import { describe, expect, test } from 'bun:test';

import { applyWorkerMaterialization } from '../src/features/worker-materialization/composition/composeWorkerMaterialization.js';
import { resolveWorkerDatabaseApis } from '../src/features/worker-materialization/composition/resolveWorkerDatabaseApis.js';
import {
  createTrustedZefixLocalHost,
  type TrustedZefixWorkerEnvironment,
} from '../src/worker/index.js';

import { createDatabaseApiManifest } from './support/createDatabaseApiManifest.js';
import { createMemoryDbAdapter } from './support/createMemoryDbAdapter.js';

const ORIGIN = 'http://localhost:8081';
const ENV: TrustedZefixWorkerEnvironment = {
  ANKH_AUTH_ALLOWED_SUBJECTS: 'user-a, user-b',
  ANKH_HOST_ALLOWED_ORIGINS: ORIGIN,
};

/*** Compose a host over an in-memory database with an observable request budget. */
function createHost(probe: { reserved: number }, subject = 'user-a') {
  return createTrustedZefixLocalHost({
    appId: 'notes',
    projectId: 'notes-project',
    environment: 'local',
    operations: {},
    database: {
      ...resolveWorkerDatabaseApis(createDatabaseApiManifest(), 'neon')!,
      createAdapter: () => ({ ...createMemoryDbAdapter(), close: () => Promise.resolve() }),
    },
    createCallerAuthentication: () => ({
      authenticateCaller: ({ credential }) =>
        Promise.resolve(
          credential === 'session'
            ? { status: 'authenticated', caller: { id: subject } }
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

/*** Request the declared list route exactly as the generated client addresses it. */
function list(token: string | undefined, origin = ORIGIN) {
  return new Request('http://127.0.0.1:3333/api/notes/notes', {
    headers: { origin, ...(token === undefined ? {} : { authorization: `Bearer ${token}` }) },
  });
}

describe('createTrustedZefixLocalHost', () => {
  test('serves a declared database route only to an authenticated, allow-listed caller', async () => {
    const probe = { reserved: 0 };
    expect((await createHost(probe).fetch(list(undefined), ENV)).status).toBe(401);
    expect((await createHost(probe, 'user-x').fetch(list('session'), ENV)).status).toBe(403);
    expect(probe.reserved).toBe(0);

    const response = await createHost(probe).fetch(list('session'), ENV);
    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(probe.reserved).toBe(0);
  });

  test('answers preflights and exposes responses to the named origin only', async () => {
    const host = createHost({ reserved: 0 });
    const preflight = (origin: string) =>
      new Request('http://127.0.0.1:3333/api/notes/notes', {
        method: 'OPTIONS',
        headers: { origin },
      });
    expect((await host.fetch(preflight(ORIGIN), ENV)).status).toBe(204);
    expect((await host.fetch(preflight('http://other.example'), ENV)).status).toBe(403);
    const foreign = await host.fetch(list('session', 'http://other.example'), ENV);
    expect(foreign.headers.get('access-control-allow-origin')).toBeNull();
  });

  test('rejects a body that is not JSON', async () => {
    const request = new Request('http://127.0.0.1:3333/api/notes/notes', {
      method: 'POST',
      headers: { authorization: 'Bearer session' },
      body: '{',
    });
    expect((await createHost({ reserved: 0 }).fetch(request, ENV)).status).toBe(400);
  });
});

describe('applyWorkerMaterialization on Minikube', () => {
  const materialize = (auth: 'neon' | 'supabase') => {
    const manifest = createDatabaseApiManifest();
    return applyWorkerMaterialization(
      {
        ...manifest,
        infra: {
          ...manifest.infra,
          environments: {
            local: {
              deployment: { compute: { provider: 'local' }, runtime: { provider: 'minikube' } },
              database: {
                provider: 'neon',
                project: {
                  credentials: { source: 'control-plane', name: 'neon' },
                  name: 'notes',
                  regionId: 'aws-eu-central-1',
                },
              },
              auth: { provider: auth, scope: 'global' },
            },
          },
        },
      },
      'project-1',
      JSON.stringify({ name: 'notes', dependencies: {} }),
      'local',
    );
  };

  test('generates the server entry and its database configuration for Neon Auth', () => {
    const result = materialize('neon');
    expect(result.files.map(({ relativePath }) => relativePath)).toEqual([
      'src/server/trustedHost.ts',
      'src/server/database.ts',
    ]);
    expect(result.files[0]?.source).toContain('const host = createTrustedZefixLocalHost({');
    expect(result.files[0]?.source).toContain('createNeonServerCallerAuthenticationPort');
    expect(result.packageSource).toContain(
      '"trusted-host:server": "bun src/server/trustedHost.ts"',
    );
  });

  test('generates nothing for another Auth provider', () => {
    expect(materialize('supabase').files).toEqual([]);
  });
});
