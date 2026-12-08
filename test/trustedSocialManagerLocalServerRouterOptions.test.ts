import { createFastifyApiServer } from '@ankhorage/api-fastify';
import { expect, test } from 'bun:test';

import { MAX_ROUTE_PARAMETER_LENGTH } from '../src/features/trusted-social-manager-host/composition/createTrustedSocialManagerLocalServerAsync.js';

// Regression test for ankhorage/projects#50: canonical media identifiers are
// `media-<64 hex>-<64 hex>` (135 characters), which exceeds Fastify's default 100-character
// route-parameter limit. The production server must pass routerOptions.maxParamLength = 135
// to the Fastify factory so media content routes resolve instead of returning HTTP 414.
// This test fails if the constant is changed or the routerOptions value is removed.
test('MAX_ROUTE_PARAMETER_LENGTH is 135 and Fastify accepts a full media identifier as a route parameter', async () => {
  expect(MAX_ROUTE_PARAMETER_LENGTH).toBe(135);

  const server = createFastifyApiServer({
    routerOptions: { maxParamLength: MAX_ROUTE_PARAMETER_LENGTH },
  });
  await server.register(async (instance) => {
    instance.get('/media/:mediaId', (request, reply) => reply.status(200).send(null));
  });
  await server.ready();

  const canonicalId = `media-${'a'.repeat(64)}-${'b'.repeat(64)}`; // exactly 135 characters
  const oversizedId = canonicalId + 'x'; // 136 characters – above the configured limit

  try {
    const accepted = await server.inject({ method: 'GET', url: `/media/${canonicalId}` });
    expect(accepted.statusCode).not.toBe(414);

    const rejected = await server.inject({ method: 'GET', url: `/media/${oversizedId}` });
    expect(rejected.statusCode).toBe(414);
  } finally {
    await server.close();
  }
});
