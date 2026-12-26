import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { composeAuthorizedApiRuntime } from '@ankhorage/api';
import type { InternalRestApiDefinition } from '@ankhorage/contracts/data';
import { expect, test } from 'bun:test';

import { createSocialManagerLocalProviderFixtures } from '../src/features/trusted-social-manager-host/composition/createSocialManagerLocalProviderFixtures.js';
import { createTrustedSocialManagerFileSystemPersistenceAsync } from '../src/features/trusted-social-manager-host/composition/createTrustedSocialManagerFileSystemPersistenceAsync.js';
import { createTrustedSocialManagerLocalHostAsync } from '../src/features/trusted-social-manager-host/composition/createTrustedSocialManagerLocalHostAsync.js';

const owner = {
  tenantId: 'tenant-a',
  projectId: 'project-a',
  environmentId: 'local',
  actorId: 'developer-a',
};
const now = () => new Date().toISOString();
const operations = [
  { id: 'projects.social.connections.connect', intent: 'create', method: 'POST' },
  { id: 'projects.social.connections.complete', intent: 'create', method: 'POST' },
  { id: 'projects.social.capabilities.read', intent: 'read', method: 'GET' },
] as const;

/*** A stored connection resolves to a binding only for the exact scope and actor that own it. */
test('resolves a publication binding only for the owner of the connection', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'social-manager-binding-'));
  try {
    const asOwner = await createLocalCallerAsync(directory, owner);
    const started = await asOwner.dispatchAsync('projects.social.connections.connect', {
      provider: 'facebook-login',
      requestedScopes: ['pages_manage_posts'],
    });
    const completed = await asOwner.dispatchAsync('projects.social.connections.complete', {
      attemptId: (started.body as { attemptId: string }).attemptId,
      payload: 'local-fixture:facebook-login:authorized',
    });
    const { connectionId } = (completed.body as { connection: { connectionId: string } })
      .connection;
    const targetId = 'local-account';

    expect(await asOwner.readCapabilityAsync(connectionId, targetId)).toMatchObject({
      status: 200,
    });
    for (const dimension of ['tenantId', 'projectId', 'environmentId', 'actorId'] as const) {
      const other = await createLocalCallerAsync(directory, { ...owner, [dimension]: 'other' });
      expect(await other.readCapabilityAsync(connectionId, targetId)).toMatchObject({
        status: 404,
      });
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

/*** Compose the real local host for one caller over the shared durable stores. */
async function createLocalCallerAsync(directory: string, caller: typeof owner) {
  const persistence = await createTrustedSocialManagerFileSystemPersistenceAsync(directory);
  const { actorId: _actorId, ...scope } = caller;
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
  const dispatchAsync = (
    operationId: (typeof operations)[number]['id'],
    body?: unknown,
    query: Readonly<Record<string, string>> = {},
  ) =>
    runtime.dispatchAsync({
      operationId,
      method: body === undefined ? 'GET' : 'POST',
      params: {},
      query,
      headers: { authorization: 'Bearer local-token' },
      body,
    });
  return {
    dispatchAsync,
    readCapabilityAsync: async (connectionId: string, targetId: string) => {
      const draft = await persistence.drafts.createAsync(scope, {
        title: 'Draft',
        text: 'Text',
        mediaIds: [],
        destinations: [{ connectionId, targetId, text: 'Text', mediaIds: [] }],
      });
      return dispatchAsync('projects.social.capabilities.read', undefined, {
        draftId: draft.id,
        revision: String(draft.revision),
        destinationIndex: '0',
      });
    },
  };
}

/*** Declare only the operations exercised here. */
function createDefinition(): InternalRestApiDefinition {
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
