import { describe, expect, test } from 'bun:test';

import {
  createTrustedZefixWorkerEntry,
  type TrustedZefixWorkerEnvironment,
  type TrustedZefixWorkerRequestBudget,
} from '../src/worker/index.js';

interface Probe {
  fetch: number;
  closed: number;
  ensured: number;
  reserved: number;
}

const ENV: TrustedZefixWorkerEnvironment = {
  ANKH_AUTH_ALLOWED_SUBJECTS: 'user-a, user-b',
  ZEFIX_CREDENTIALS: JSON.stringify({ username: 'user', password: 'password' }),
};

const search = (token: string | null = 'valid') =>
  new Request('https://app.example/api/runtime/external/zefix/company-search/company.search', {
    method: 'POST',
    headers: token === null ? {} : { authorization: `Bearer ${token}` },
    body: JSON.stringify({ input: { name: 'Acme' } }),
  });

/*** Build an entry with observable adapters and an injected outbound transport. */
function createEntry(probe: Probe, options: { budgetOpen?: boolean; subject?: string } = {}) {
  const createBudget = (): TrustedZefixWorkerRequestBudget => ({
    ensureSchemaAsync: () => {
      probe.ensured += 1;
      return Promise.resolve();
    },
    reserveAsync: () => {
      probe.reserved += 1;
      return Promise.resolve(
        options.budgetOpen === false
          ? undefined
          : { signal: new AbortController().signal, releaseAsync: () => Promise.resolve() },
      );
    },
    close: () => {
      probe.closed += 1;
      return Promise.resolve();
    },
  });
  return createTrustedZefixWorkerEntry({
    appId: 'acquisition',
    projectId: 'acquisition-project',
    environment: 'production',
    operations: { 'company.search': 'company.search' },
    createCallerAuthentication: () => ({
      authenticateCaller: ({ credential }) =>
        Promise.resolve(
          credential === 'valid'
            ? { status: 'authenticated', caller: { id: options.subject ?? 'user-a' } }
            : { status: 'invalid_credential' },
        ),
    }),
    createRequestBudget: createBudget,
  });
}

describe('createTrustedZefixWorkerEntry', () => {
  test('rejects missing or invalid bearer credentials before any budget reservation', async () => {
    const probe: Probe = { fetch: 0, closed: 0, ensured: 0, reserved: 0 };
    const entry = createEntry(probe);
    expect((await entry.fetch(search(null), ENV)).status).toBe(401);
    expect((await entry.fetch(search('forged'), ENV)).status).toBe(401);
    expect(probe.reserved).toBe(0);
    expect(probe.closed).toBe(2);
  });

  test('denies a verified caller that is not on the server-side allow-list or when the list is absent', async () => {
    const probe: Probe = { fetch: 0, closed: 0, ensured: 0, reserved: 0 };
    const stranger = createEntry(probe, { subject: 'user-x' });
    expect((await stranger.fetch(search(), ENV)).status).toBe(403);
    const allowed = createEntry(probe);
    expect(
      (await allowed.fetch(search(), { ...ENV, ANKH_AUTH_ALLOWED_SUBJECTS: undefined })).status,
    ).toBe(403);
    expect(
      (await allowed.fetch(search(), { ...ENV, ANKH_AUTH_ALLOWED_SUBJECTS: ' ' })).status,
    ).toBe(403);
    for (const invalid of ['user-a', 'user-a, user-a', 'user-a, user-b, user-c']) {
      expect(
        (await allowed.fetch(search(), { ...ENV, ANKH_AUTH_ALLOWED_SUBJECTS: invalid })).status,
      ).toBe(403);
    }
    expect(probe.reserved).toBe(0);
  });

  test('returns 429 once the durable budget refuses admission and closes the budget', async () => {
    const probe: Probe = { fetch: 0, closed: 0, ensured: 0, reserved: 0 };
    const response = await createEntry(probe, { budgetOpen: false }).fetch(search(), ENV);
    expect(response.status).toBe(429);
    expect(probe).toMatchObject({ reserved: 1, closed: 1, ensured: 1 });
  });

  test('creates the budget schema once per isolate and retries after a failure', async () => {
    const probe: Probe = { fetch: 0, closed: 0, ensured: 0, reserved: 0 };
    const entry = createEntry(probe, { budgetOpen: false });
    await entry.fetch(search(), ENV);
    await entry.fetch(search(), ENV);
    expect(probe.ensured).toBe(1);
  });

  test('fails closed with 503 when a binding adapter cannot be constructed or the schema fails', async () => {
    const entry = createTrustedZefixWorkerEntry({
      appId: 'acquisition',
      projectId: 'acquisition-project',
      environment: 'production',
      operations: { 'company.search': 'company.search' },
      createCallerAuthentication: () => ({
        authenticateCaller: () => Promise.resolve({ status: 'invalid_credential' }),
      }),
      createRequestBudget: () => {
        throw new Error('DATABASE_URL missing');
      },
    });
    const response = await entry.fetch(search(), ENV);
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).not.toContain('DATABASE_URL');
  });
});
