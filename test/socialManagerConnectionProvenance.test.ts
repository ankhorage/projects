import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { composeAuthorizedApiRuntime } from '@ankhorage/api';
import type { InternalRestApiDefinition } from '@ankhorage/contracts/data';
import { describe, expect, test } from 'bun:test';

import { createSocialManagerLocalProviderFixtures } from '../src/features/trusted-social-manager-host/composition/createSocialManagerLocalProviderFixtures.js';
import { createTrustedSocialManagerFileSystemPersistenceAsync } from '../src/features/trusted-social-manager-host/composition/createTrustedSocialManagerFileSystemPersistenceAsync.js';
import { createTrustedSocialManagerLocalHostAsync } from '../src/features/trusted-social-manager-host/composition/createTrustedSocialManagerLocalHostAsync.js';

const scope = { tenantId: 'tenant-a', projectId: 'project-a', environmentId: 'local' };
const caller = { ...scope, actorId: 'developer-a' };
const now = () => new Date().toISOString();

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
});

/*** Compose the real local host and dispatch its connection operations as the configured developer. */
async function createLocalDispatcherAsync(directory: string) {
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
  const runtime = composeAuthorizedApiRuntime(host.composition);
  return (
    operation: 'complete' | 'connect' | 'list' | 'refresh',
    body?: unknown,
    params: Readonly<Record<string, string>> = {},
  ) =>
    runtime.dispatchAsync({
      operationId: `projects.social.connections.${operation}`,
      method: operation === 'list' ? 'GET' : 'POST',
      params,
      query: {},
      headers: { authorization: 'Bearer local-token' },
      body,
    });
}

/*** Declare only the connection operations exercised here. */
function createDefinition(): InternalRestApiDefinition {
  const operations = [
    { id: 'projects.social.connections.list', intent: 'read', method: 'GET' },
    { id: 'projects.social.connections.connect', intent: 'create', method: 'POST' },
    { id: 'projects.social.connections.complete', intent: 'create', method: 'POST' },
    { id: 'projects.social.connections.refresh', intent: 'create', method: 'POST' },
  ] as const;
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
