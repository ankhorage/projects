import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import * as apiFastify from '@ankhorage/api-fastify';
import { type Mock, afterEach, expect, spyOn, test } from 'bun:test';
import type { InternalRestApiDefinition } from '@ankhorage/contracts/data';

import {
  MAX_ROUTE_PARAMETER_LENGTH,
  createTrustedSocialManagerLocalServerAsync,
} from '../src/features/trusted-social-manager-host/composition/createTrustedSocialManagerLocalServerAsync.js';
import { SOCIAL_MANAGER_MEDIA_UPLOAD_POLICY } from '../src/features/trusted-social-manager-host/constants/mediaUpload.js';

let spy: Mock<() => unknown> | undefined;

afterEach(() => {
  spy?.mockRestore();
  spy = undefined;
});

test('createTrustedSocialManagerLocalServerAsync passes bounded media and router policies to Fastify factory', async () => {
  let capturedFastifyOptions: unknown;
  spy = spyOn(apiFastify, 'createFastifyApiServer').mockImplementation((options: unknown) => {
    capturedFastifyOptions = options;
    return {
      close: async () => {},
      register: async () => {},
      route: () => {},
      get: () => {},
      ready: async () => {},
    } as never;
  });
  const directory = await mkdtemp(join(tmpdir(), 'test-router-options-'));
  try {
    const server = await createTrustedSocialManagerLocalServerAsync({
      appId: 'test',
      dataDirectory: directory,
      definition: createDefinition(),
      development: { enabled: true, hostname: '127.0.0.1', token: 'test-token' },
      scope: { tenantId: 't', projectId: 'p', environmentId: 'local' },
      caller: { tenantId: 't', projectId: 'p', environmentId: 'local', actorId: 'dev' },
    });
    await server.closeAsync();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
  expect(MAX_ROUTE_PARAMETER_LENGTH).toBe(135);
  expect(spy).toHaveBeenCalledTimes(1);
  expect(capturedFastifyOptions).toMatchObject({
    bodyLimit: SOCIAL_MANAGER_MEDIA_UPLOAD_POLICY.maximumRequestBodyByteLength,
    routerOptions: { maxParamLength: MAX_ROUTE_PARAMETER_LENGTH },
    forceCloseConnections: true,
  });
});

test('Social Manager media body policy includes JSON and base64 overhead while remaining bounded', () => {
  for (const upload of [
    { byteLength: 2_400_000, contentType: 'image/jpeg', name: 'editor.jpg' },
    { byteLength: 3_100_000, contentType: 'image/png', name: 'asset.png' },
  ]) {
    const body = JSON.stringify({
      base64: Buffer.alloc(upload.byteLength).toString('base64'),
      contentType: upload.contentType,
      name: upload.name,
    });
    expect(Buffer.byteLength(body)).toBeLessThanOrEqual(
      SOCIAL_MANAGER_MEDIA_UPLOAD_POLICY.maximumRequestBodyByteLength,
    );
  }
  expect(SOCIAL_MANAGER_MEDIA_UPLOAD_POLICY.maximumRequestBodyByteLength).toBeLessThan(
    6 * 1024 * 1024,
  );
});

/*** Declare the minimal Social Manager list route required to satisfy the host composition. */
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
