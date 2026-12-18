import { describe, expect, test } from 'bun:test';

import { createTrustedZefixWorkerHandler } from '../src/index.js';

interface Counters {
  redirect?: string | undefined;
  fetch: number;
  reserve: number;
  release: number;
  signal?: AbortSignal | undefined;
}

/*** Build a handler with observable budget, credential and transport ports. */
function createHandler(
  counters: Counters,
  overrides: Partial<Parameters<typeof createTrustedZefixWorkerHandler>[0]> = {},
  budgetOpen = true,
) {
  return createTrustedZefixWorkerHandler({
    appId: 'acquisition',
    projectId: 'acquisition',
    environment: 'production',
    operations: { 'zefix.search': 'company.search' },
    authenticateCallerAsync: () => Promise.resolve({ subject: 'user-a' }),
    authorizeCallerAsync: () => Promise.resolve(true),
    requestBudget: {
      reserveAsync: () => {
        counters.reserve += 1;
        return Promise.resolve(
          budgetOpen
            ? {
                signal: new AbortController().signal,
                releaseAsync: () => {
                  counters.release += 1;
                  return Promise.resolve();
                },
              }
            : undefined,
        );
      },
    },
    resolveCredentialsAsync: () => Promise.resolve({ username: 'user', password: 'password' }),
    fetch: (_url, init) => {
      counters.fetch += 1;
      counters.signal = init.signal;
      counters.redirect = init.redirect;
      expect(init.headers.authorization).toBe(`Basic ${btoa('user:password')}`);
      return Promise.resolve({
        status: 200,
        text: () => Promise.resolve('[{"uid":"CHE-123.456.789","name":"Acme","wire":"never"}]'),
      });
    },
    ...overrides,
  });
}

const search = (operationId = 'zefix.search', endpointId = 'company-search') =>
  new Request(`https://app.example/api/runtime/external/zefix/${endpointId}/${operationId}`, {
    method: 'POST',
    body: JSON.stringify({ input: { name: 'Acme' } }),
  });

describe('createTrustedZefixWorkerHandler', () => {
  test('admits one budgeted request, forwards the abort signal and returns only curated data', async () => {
    const counters: Counters = { fetch: 0, reserve: 0, release: 0 };
    const response = await createHandler(counters)(search());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([{ uid: 'CHE-123.456.789', name: 'Acme' }]);
    expect(counters).toMatchObject({ fetch: 1, reserve: 1, release: 1 });
    expect(counters.signal).toBeInstanceOf(AbortSignal);
  });

  test('forbids redirects so one reservation issues exactly one upstream request', async () => {
    const counters: Counters = { fetch: 0, reserve: 0, release: 0 };
    await createHandler(counters)(search());
    expect(counters.redirect).toBe('error');

    const platform: { init?: RequestInit; calls: number } = { calls: 0 };
    const original = globalThis.fetch;
    globalThis.fetch = ((_url: unknown, init?: RequestInit) => {
      platform.calls += 1;
      if (init !== undefined) platform.init = init;
      return Promise.resolve(new Response('[]', { status: 200 }));
    }) as typeof fetch;
    try {
      const handler = createTrustedZefixWorkerHandler({
        appId: 'acquisition',
        projectId: 'acquisition',
        environment: 'production',
        operations: { 'zefix.search': 'company.search' },
        authenticateCallerAsync: () => Promise.resolve({ subject: 'user-a' }),
        authorizeCallerAsync: () => Promise.resolve(true),
        requestBudget: {
          reserveAsync: () =>
            Promise.resolve({
              signal: new AbortController().signal,
              releaseAsync: () => Promise.resolve(),
            }),
        },
        resolveCredentialsAsync: () => Promise.resolve({ username: 'user', password: 'password' }),
      });
      expect((await handler(search())).status).toBe(200);
    } finally {
      globalThis.fetch = original;
    }
    expect(platform.calls).toBe(1);
    expect(platform.init?.redirect).toBe('error');
  });

  test('rejects an unauthenticated caller before the budget or transport', async () => {
    const counters: Counters = { fetch: 0, reserve: 0, release: 0 };
    const response = await createHandler(counters, {
      authenticateCallerAsync: () => Promise.resolve(undefined),
    })(search());
    expect(response.status).toBe(401);
    expect(counters).toMatchObject({ fetch: 0, reserve: 0 });
  });

  test('rejects operations outside the application allowlist or canonical endpoint', async () => {
    const counters: Counters = { fetch: 0, reserve: 0, release: 0 };
    const handler = createHandler(counters);
    expect((await handler(search('zefix.delete'))).status).toBe(404);
    expect((await handler(search('zefix.search', 'company-uid'))).status).toBe(404);
    expect(counters).toMatchObject({ fetch: 0, reserve: 0 });
  });

  test('executes allowlisted legal-form requests through their canonical endpoint only', async () => {
    const counters: Counters = { fetch: 0, reserve: 0, release: 0 };
    const handler = createHandler(counters, {
      operations: { 'zefix.legal-forms': 'legal-form.list' },
      fetch: () => {
        counters.fetch += 1;
        return Promise.resolve({
          status: 200,
          text: () =>
            Promise.resolve(
              '[{"id":2,"uid":"0101","name":{"de":"Aktiengesellschaft"},"wire":"never"}]',
            ),
        });
      },
    });
    const response = await handler(
      new Request('https://app.example/api/runtime/external/zefix/legal-forms/zefix.legal-forms', {
        method: 'POST',
        body: JSON.stringify({ input: {} }),
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([
      { id: 2, uid: '0101', name: { de: 'Aktiengesellschaft' } },
    ]);
    expect(counters).toMatchObject({ fetch: 1, reserve: 1, release: 1 });
  });

  test('executes declared LINDAS discovery with bounded geographic input and no Zefix credentials', async () => {
    const counters: Counters = { fetch: 0, reserve: 0, release: 0 };
    let credentials = 0;
    const handler = createHandler(counters, {
      operations: { 'company.discover': 'lindas-zefix.company.discover' },
      resolveCredentialsAsync: () => {
        credentials += 1;
        return Promise.resolve(undefined);
      },
      fetch: (url, init) => {
        counters.fetch += 1;
        expect(url).toBe('https://register.ld.admin.ch/query/');
        expect(init.headers.authorization).toBeUndefined();
        expect(init.headers['content-type']).toContain('application/x-www-form-urlencoded');
        expect(String(init.body)).toContain('LIMIT+25');
        expect(String(init.body)).not.toContain('untrusted');
        return Promise.resolve({
          status: 200,
          headers: { 'content-type': 'application/json' },
          text: () => Promise.resolve('{"results":{"bindings":[]}}'),
        });
      },
    });
    const response = await handler(
      new Request(
        'https://app.example/api/runtime/external/lindas-zefix/company-discovery/company.discover',
        {
          method: 'POST',
          body: JSON.stringify({ input: { cantonId: 2, limit: 25, municipalityId: 351 } }),
        },
      ),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ results: { bindings: [] } });
    expect(credentials).toBe(0);
    expect(counters).toMatchObject({ fetch: 1, reserve: 1, release: 1 });
  });

  test('rejects arbitrary SPARQL and oversized LINDAS discovery before transport execution', async () => {
    const counters: Counters = { fetch: 0, reserve: 0, release: 0 };
    const handler = createHandler(counters, {
      operations: { 'company.discover': 'lindas-zefix.company.discover' },
    });
    for (const input of [
      { cantonId: 2, limit: 101 },
      { cantonId: 2, limit: 1, query: 'SELECT * WHERE { ?s ?p ?o }' },
    ]) {
      const response = await handler(
        new Request(
          'https://app.example/api/runtime/external/lindas-zefix/company-discovery/company.discover',
          { method: 'POST', body: JSON.stringify({ input }) },
        ),
      );
      expect(response.status).toBe(502);
    }
    expect(counters).toMatchObject({ fetch: 0, reserve: 2, release: 2 });
  });

  test('fails closed with 429 once the durable budget is exhausted', async () => {
    const counters: Counters = { fetch: 0, reserve: 0, release: 0 };
    const response = await createHandler(counters, {}, false)(search());
    expect(response.status).toBe(429);
    expect(counters).toMatchObject({ fetch: 0, reserve: 1 });
  });

  test('does not call Zefix when credentials are unavailable and still releases the reservation', async () => {
    const counters: Counters = { fetch: 0, reserve: 0, release: 0 };
    const response = await createHandler(counters, {
      resolveCredentialsAsync: () => Promise.resolve(undefined),
    })(search());
    expect(response.status).toBe(424);
    expect(counters).toMatchObject({ fetch: 0, release: 1 });
  });

  test('requires immutable scope identities', () => {
    const counters: Counters = { fetch: 0, reserve: 0, release: 0 };
    expect(() => createHandler(counters, { appId: ' ' })).toThrow();
  });
});
