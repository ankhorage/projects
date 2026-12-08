import { createServer } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { AppManifest } from '@ankhorage/contracts';
import type { InternalRestApiDefinition } from '@ankhorage/contracts/data';
import { describe, expect, test } from 'bun:test';

import {
  createTrustedSocialManagerLocalServerAsync,
  findTrustedSocialManagerApiDefinition,
} from '../src/index.js';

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

describe('findTrustedSocialManagerApiDefinition', () => {
  test('returns the internal API whose handlers declare a projects.social.* capability', () => {
    const result = findTrustedSocialManagerApiDefinition(
      createManifestWithApis({ socialManager: createDefinition() }),
    );
    expect(result).toBeDefined();
    expect(result?.origin).toBe('internal');
    expect(result?.id).toBe('social-manager');
  });

  test('returns undefined when the manifest has no APIs', () => {
    expect(findTrustedSocialManagerApiDefinition(createManifestWithApis({}))).toBeUndefined();
  });

  test('returns undefined when all APIs have an external origin', () => {
    const external = {
      ...createDefinition(),
      origin: 'external',
    } as unknown as InternalRestApiDefinition;
    expect(
      findTrustedSocialManagerApiDefinition(createManifestWithApis({ social: external })),
    ).toBeUndefined();
  });

  test('returns undefined when no handler has a projects.social.* capability prefix', () => {
    const nonSocial: InternalRestApiDefinition = {
      ...createDefinition(),
      handlers: {
        'projects.zefix.search': {
          operationId: 'projects.zefix.search',
          capability: 'projects.zefix.search',
        },
      },
    };
    expect(
      findTrustedSocialManagerApiDefinition(createManifestWithApis({ zefix: nonSocial })),
    ).toBeUndefined();
  });

  test('returns the first matching API when multiple APIs are present', () => {
    const nonSocial: InternalRestApiDefinition = {
      ...createDefinition(),
      id: 'other-api',
      handlers: {
        'projects.zefix.search': {
          operationId: 'projects.zefix.search',
          capability: 'projects.zefix.search',
        },
      },
    };
    const result = findTrustedSocialManagerApiDefinition(
      createManifestWithApis({ other: nonSocial, socialManager: createDefinition() }),
    );
    expect(result?.id).toBe('social-manager');
  });
});

// Canonical media identifiers are `media-<64 hex>-<64 hex>` = 6 + 64 + 1 + 64 = 135 characters,
// which must equal maxParamLength passed to createFastifyApiServer to allow exactly those identifiers.
test('canonical media identifier format is exactly the route parameter length limit (135 chars)', () => {
  const segment = 'a'.repeat(64);
  const identifier = `media-${segment}-${segment}`;
  expect(identifier).toMatch(/^media-[a-f0-9]{64}-[a-f0-9]{64}$/);
  expect(identifier).toHaveLength(135);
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

/*** Build a minimal AppManifest stub with caller-supplied API entries for pure-function tests. */
function createManifestWithApis(apis: Record<string, unknown>): AppManifest {
  return { infra: { apis } } as unknown as AppManifest;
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
