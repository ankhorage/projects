import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { composeAuthorizedApiRuntime } from '@ankhorage/api';
import type { InternalRestApiDefinition } from '@ankhorage/contracts/data';
import { describe, expect, test } from 'bun:test';

import { createTrustedSocialManagerHost } from '../src/features/trusted-social-manager-host/composition/createTrustedSocialManagerHost.js';
import { createSocialManagerLocalProviderFixtures } from '../src/features/trusted-social-manager-host/composition/createSocialManagerLocalProviderFixtures.js';
import { createTrustedSocialManagerFileSystemPersistenceAsync } from '../src/features/trusted-social-manager-host/composition/createTrustedSocialManagerFileSystemPersistenceAsync.js';
import { createTrustedSocialManagerLocalHostAsync } from '../src/features/trusted-social-manager-host/composition/createTrustedSocialManagerLocalHostAsync.js';

const scope = { tenantId: 'tenant-a', projectId: 'project-a', environmentId: 'local' };
const caller = { ...scope, actorId: 'developer-a' };
const now = () => new Date().toISOString();
const connectionOperations = [
  'complete',
  'connect',
  'destinations.list',
  'health',
  'list',
  'reconnect',
  'refresh',
] as const;
type ConnectionOperation = (typeof connectionOperations)[number];
const readOperations = new Set<ConnectionOperation>(['destinations.list', 'health', 'list']);

describe('Social Manager connection provenance', () => {
  test('publishes server-owned fixture provenance on every connection read, ignoring client claims', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'social-manager-provenance-'));
    try {
      const dispatchAsync = await createLocalDispatcherAsync(directory);
      const started = await dispatchAsync('connect', {
        provider: 'facebook-login',
        requestedScopes: ['pages_manage_posts'],
        authorizationProvenance: 'provider',
      });
      const completed = await dispatchAsync('complete', {
        attemptId: readString(started.body, 'attemptId'),
        payload: 'local-fixture:facebook-login:authorized',
        authorizationProvenance: 'provider',
      });
      expect(completed).toMatchObject({
        status: 200,
        body: { connection: { authorizationProvenance: 'local-fixture' } },
      });

      // A fresh host over the same directory stands in for a reload.
      const reloadedAsync = await createLocalDispatcherAsync(directory);
      const listed = await reloadedAsync('list');
      expect(listed).toMatchObject({
        status: 200,
        body: [{ authorizationProvenance: 'local-fixture', status: 'connected' }],
      });
      const connectionId = readString((listed.body as unknown[])[0], 'connectionId');
      const refreshed = await reloadedAsync('refresh', undefined, { connectionId });
      expect(refreshed).toMatchObject({
        status: 200,
        body: { connection: { authorizationProvenance: 'local-fixture' } },
      });
      const exposed = JSON.stringify([completed.body, listed.body, refreshed.body]);
      expect(exposed).not.toContain('authorizationRef');
      expect(exposed).not.toContain('authorizationId');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test('keeps recorded fixture provenance when the host becomes a provider host', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'social-manager-provenance-'));
    try {
      const localAsync = await createLocalDispatcherAsync(directory);
      const connectionId = await connectAsync(localAsync);
      const providerAsync = await createLocalDispatcherAsync(directory, 'provider');

      expect(await providerAsync('list')).toMatchObject({
        body: [{ connectionId, authorizationProvenance: 'local-fixture' }],
      });
      for (const operation of ['refresh', 'health', 'destinations.list'] as const) {
        expect(await providerAsync(operation, undefined, { connectionId })).toMatchObject({
          status: 409,
          body: { error: { code: 'connection_provenance_mismatch' } },
        });
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test('never turns a record of unknown provenance into a provider connection', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'social-manager-provenance-'));
    try {
      const connectionId = await connectAsync(await createLocalDispatcherAsync(directory));
      await removeRecordedProvenanceAsync(directory);
      const providerAsync = await createLocalDispatcherAsync(directory, 'provider');

      const refreshed = await providerAsync('refresh', undefined, { connectionId });
      expect(refreshed.status).toBe(409);
      expect(await providerAsync('list')).toMatchObject({
        body: [{ connectionId, authorizationProvenance: 'unknown' }],
      });

      // A completed reauthorization is the only way to establish provenance.
      const started = await providerAsync('reconnect', undefined, { connectionId });
      const completed = await providerAsync('complete', {
        attemptId: readString(started.body, 'attemptId'),
        payload: 'local-fixture:facebook-login:authorized',
      });
      expect(completed).toMatchObject({
        status: 200,
        body: { connection: { connectionId, authorizationProvenance: 'provider' } },
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

/*** Authorize one Facebook fixture account and return its connection identity. */
async function connectAsync(dispatchAsync: Awaited<ReturnType<typeof createLocalDispatcherAsync>>) {
  const started = await dispatchAsync('connect', {
    provider: 'facebook-login',
    requestedScopes: ['pages_manage_posts'],
  });
  const completed = await dispatchAsync('complete', {
    attemptId: readString(started.body, 'attemptId'),
    payload: 'local-fixture:facebook-login:authorized',
  });
  return readString((completed.body as { connection: unknown }).connection, 'connectionId');
}

/*** Rewrite the stored document into the shape written before provenance was recorded. */
async function removeRecordedProvenanceAsync(directory: string) {
  const path = join(directory, 'connection', 'state.json');
  const document = JSON.parse(await readFile(path, 'utf8')) as {
    connections: Record<string, unknown>[];
  };
  const connections = document.connections.map(
    ({ authorizationProvenance: _provenance, ...record }) => record,
  );
  await writeFile(path, JSON.stringify({ ...document, connections }));
}

/*** Compose the real local host and dispatch its connection operations as the configured developer. */
async function createLocalDispatcherAsync(directory: string, authorizationProvenance?: 'provider') {
  const persistence = await createTrustedSocialManagerFileSystemPersistenceAsync(directory);
  const host = await createTrustedSocialManagerLocalHostAsync({
    input: {
      appId: 'social-manager',
      caller,
      scope,
      dataDirectory: directory,
      definition: createDefinition(),
      development: { enabled: true, hostname: '127.0.0.1', token: 'local-token' },
    },
    persistence,
    fixtures: createSocialManagerLocalProviderFixtures({
      operations: persistence.operations,
      now,
    }),
    now,
  });
  const runtime = composeAuthorizedApiRuntime(
    authorizationProvenance === undefined
      ? host.composition
      : createProviderDeclaringComposition(persistence),
  );
  return (
    operation: ConnectionOperation,
    body?: unknown,
    params: Readonly<Record<string, string>> = {},
  ) =>
    runtime.dispatchAsync({
      operationId: `projects.social.connections.${operation}`,
      method: readOperations.has(operation) ? 'GET' : 'POST',
      params,
      query: {},
      headers: { authorization: 'Bearer local-token' },
      body,
    });
}

/*** Recompose the same store and adapter in a host that declares the provider boundary. */
function createProviderDeclaringComposition(
  persistence: Awaited<ReturnType<typeof createTrustedSocialManagerFileSystemPersistenceAsync>>,
) {
  const fixtures = createSocialManagerLocalProviderFixtures({
    operations: persistence.operations,
    now,
  });
  return createTrustedSocialManagerHost({
    appId: 'social-manager',
    scope,
    definition: createDefinition(),
    drafts: persistence.drafts,
    connection: {
      store: persistence.connection,
      authorization: fixtures.authorization,
      authorizationProvenance: 'provider',
      now,
      healthAsync: fixtures.healthAsync,
      revocation: fixtures.revocation,
    },
    authenticateCallerAsync: () => Promise.resolve(caller),
    authorizeCallerAsync: () => Promise.resolve(true),
  }).composition;
}

/*** Declare only the connection operations exercised here. */
function createDefinition(): InternalRestApiDefinition {
  const operations = connectionOperations.map((operation) => ({
    id: `projects.social.connections.${operation}` as const,
    intent: readOperations.has(operation) ? ('read' as const) : ('create' as const),
    method: readOperations.has(operation) ? ('GET' as const) : ('POST' as const),
  }));
  return {
    id: 'social-manager',
    origin: 'internal',
    protocol: 'rest',
    basePath: '/internal',
    endpoints: Object.fromEntries(
      operations.map(({ id, intent, method }) => [
        id,
        { id, kind: 'http', operations: { [id]: { id, protocol: 'http', intent, method } } },
      ]),
    ),
    handlers: Object.fromEntries(
      operations.map(({ id }) => [id, { operationId: id, capability: id }]),
    ),
  };
}

/*** Read one string field from an untyped response body. */
function readString(body: unknown, field: string): string {
  const value = (body as Record<string, unknown>)[field];
  if (typeof value !== 'string') throw new Error(`Expected a string ${field}.`);
  return value;
}
