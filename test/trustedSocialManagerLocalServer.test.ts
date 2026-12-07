import { Buffer } from 'node:buffer';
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

test('serves canonical media identifiers while keeping route parameters bounded', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'social-manager-local-server-'));
  const port = await reserveLoopbackPortAsync();
  const server = await createTrustedSocialManagerLocalServerAsync({
    appId: 'social-manager',
    dataDirectory: directory,
    definition: createMediaDefinition(),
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
    const base = `http://127.0.0.1:${port}/api/social-manager/media`;
    const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
    const upload = await fetch(base, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'pixel.png',
        contentType: 'image/png',
        base64: Buffer.from(pngBytes).toString('base64'),
      }),
    });
    expect(upload.status).toBe(201);
    const { mediaId } = (await upload.json()) as { mediaId: string };
    expect(mediaId).toMatch(/^media-[a-f0-9]{64}-[a-f0-9]{64}$/);

    const content = await fetch(`${base}/${mediaId}/content`, { headers });
    expect(content.status).toBe(200);
    expect(content.headers.get('cache-control')).toContain('no-store');
    expect(new Uint8Array(await content.arrayBuffer())).toEqual(pngBytes);

    expect((await fetch(`${base}/${mediaId}/content`)).status).toBe(403);
    expect((await fetch(`${base}/${'a'.repeat(136)}/content`, { headers })).status).toBe(414);
  } finally {
    await server.closeAsync();
    await rm(directory, { recursive: true, force: true });
  }
});

const pngBytes = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1,
  0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89,
]);

/*** Declare the generated application's media upload and content routes. */
function createMediaDefinition(): InternalRestApiDefinition {
  return {
    id: 'social-manager',
    origin: 'internal',
    protocol: 'rest',
    basePath: '/api/social-manager',
    endpoints: {
      upload: {
        id: 'upload',
        kind: 'http',
        path: '/media',
        operations: {
          'projects.social.media.upload': {
            id: 'projects.social.media.upload',
            protocol: 'http',
            intent: 'create',
            method: 'POST',
          },
        },
      },
      content: {
        id: 'content',
        kind: 'http',
        path: '/media/:mediaId/content',
        operations: {
          'projects.social.media.content': {
            id: 'projects.social.media.content',
            protocol: 'http',
            intent: 'read',
            method: 'GET',
          },
        },
      },
    },
    handlers: {
      'projects.social.media.upload': {
        operationId: 'projects.social.media.upload',
        capability: 'projects.social.media.upload',
      },
      'projects.social.media.content': {
        operationId: 'projects.social.media.content',
        capability: 'projects.social.media.content',
      },
    },
  };
}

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
