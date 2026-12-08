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

let spy: Mock<() => unknown> | undefined;

afterEach(() => {
  spy?.mockRestore();
  spy = undefined;
});

test('createTrustedSocialManagerLocalServerAsync passes routerOptions.maxParamLength to Fastify factory', async () => {
  let capturedFastifyOptions: unknown;
  spy = spyOn(apiFastify, 'createFastifyApiServer').mockImplementation((options: unknown) => {
    capturedFastifyOptions = options;
    return {
      close: async () => {},
      register: async () => {},
      route: () => {},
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
    routerOptions: { maxParamLength: MAX_ROUTE_PARAMETER_LENGTH },
  });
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
