import { createServer } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { InternalRestApiDefinition } from '@ankhorage/contracts/data';
import { expect, test } from 'bun:test';

import { createTrustedSocialManagerLocalServerAsync } from '../src/index.js';

const browserOrigin = 'http://localhost:8081';
const token = 'local-token';

test('registers the declared Social Manager route once and permits authenticated Expo Web requests', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'social-manager-local-server-'));
  const port = await reserveLoopbackPortAsync();
  const server = await createTrustedSocialManagerLocalServerAsync({
    appId: 'social-manager',
    dataDirectory: directory,
    definition: createDefinition(),
    development: { enabled: true, hostname: '127.0.0.1', token },
    scope: { tenantId: 'tenant-a', projectId: 'project-a', environmentId: 'local' },
    caller: {
      tenantId: 'tenant-a',
      projectId: 'project-a',
      environmentId: 'local',
      actorId: 'developer-a',
    },
  });
  try {
    await server.listenAsync(port);
    const endpoint = `http://127.0.0.1:${port}/api/social-manager/drafts`;
    const preflight = await fetch(endpoint, {
      method: 'OPTIONS',
      headers: {
        origin: browserOrigin,
        'access-control-request-method': 'GET',
        'access-control-request-headers': 'authorization',
      },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe(browserOrigin);
    expect(preflight.headers.get('access-control-allow-headers')).toContain('authorization');

    const authenticated = await fetch(endpoint, {
      headers: { authorization: `Bearer ${token}`, origin: browserOrigin },
    });
    expect(authenticated.status).toBe(200);
    expect(authenticated.headers.get('access-control-allow-origin')).toBe(browserOrigin);
    expect(await authenticated.json()).toEqual([]);

    expect(
      (await fetch(`http://127.0.0.1:${port}/api/social-manager/api/social-manager/drafts`)).status,
    ).toBe(404);
    expect((await fetch(endpoint, { headers: { origin: browserOrigin } })).status).toBe(403);
  } finally {
    await server.closeAsync();
    await rm(directory, { recursive: true, force: true });
  }
});

test('closes while an invalidation subscription is still open', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'social-manager-local-server-'));
  const port = await reserveLoopbackPortAsync();
  const caller = {
    tenantId: 'tenant-a',
    projectId: 'project-a',
    environmentId: 'local',
    actorId: 'developer-a',
  };
  const server = await createTrustedSocialManagerLocalServerAsync({
    appId: 'social-manager',
    dataDirectory: directory,
    definition: createDefinition(),
    development: { enabled: true, hostname: '127.0.0.1', token },
    scope: caller,
    caller,
  });
  try {
    await server.listenAsync(port);
    const subscription = fetch(
      `http://127.0.0.1:${port}/api/social-manager/subscriptions/projects.social.publications.invalidation`,
      { headers: { authorization: `Bearer ${token}` } },
    ).then(
      () => 'ended',
      () => 'ended',
    );
    await Bun.sleep(100);
    await server.closeAsync();
    expect(await subscription).toBe('ended');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

/*** Declare the generated application's canonical Social Manager list route. */
function createDefinition(): InternalRestApiDefinition {
  return {
    id: 'social-manager',
    origin: 'internal',
    protocol: 'rest',
    basePath: '/api/social-manager',
    endpoints: {
      drafts: {
        id: 'drafts',
        kind: 'http',
        path: '/drafts',
        operations: {
          'projects.social.drafts.list': {
            id: 'projects.social.drafts.list',
            protocol: 'http',
            intent: 'read',
            method: 'GET',
          },
        },
      },
    },
    handlers: {
      'projects.social.drafts.list': {
        operationId: 'projects.social.drafts.list',
        capability: 'projects.social.drafts.list',
      },
    },
  };
}

/*** Reserve an otherwise unused loopback port for the isolated local-server test. */
async function reserveLoopbackPortAsync(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (address === null || typeof address === 'string') {
    await new Promise<void>((resolve, reject) => server.close((error) => error ?? resolve()));
    throw new Error('Unable to reserve a loopback port for the Social Manager server.');
  }
  await new Promise<void>((resolve, reject) => server.close((error) => error ?? resolve()));
  return address.port;
}
