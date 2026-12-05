import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, test } from 'bun:test';

import {
  createSocialManagerMediaOperations,
  createSocialManagerMediaStoreAsync,
} from '../src/index.js';

const caller = {
  tenantId: 'tenant-a',
  projectId: 'project-a',
  environmentId: 'local',
  actorId: 'actor-a',
};

describe('Social Manager media operations', () => {
  test('delivers persisted bytes only to the authenticated caller without a credential-bearing URL', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'social-manager-media-operations-'));
    try {
      const store = await createSocialManagerMediaStoreAsync(directory);
      const operations = createSocialManagerMediaOperations(
        { isReferencedAsync: async () => false, store },
        (request) => (request.headers.authorization === 'Bearer caller-a' ? caller : undefined),
      );
      const uploadOperation = operation(operations, 'projects.social.media.upload');
      const contentOperation = operation(operations, 'projects.social.media.content');
      const upload = await uploadOperation.handler(
        request({
          authorization: 'Bearer caller-a',
          body: { base64: 'iVBORw==', contentType: 'image/png', name: 'launch.png' },
        }),
        context,
      );
      expect(upload).toMatchObject({ status: 201, body: { name: 'launch.png' } });
      const mediaId = (upload.body as { readonly mediaId: string }).mediaId;
      const content = await contentOperation.handler(
        request({ authorization: 'Bearer caller-a', params: { mediaId } }),
        context,
      );
      expect(content).toEqual({
        body: new Uint8Array([137, 80, 78, 71]),
        headers: {
          'cache-control': 'private, no-store',
          'content-type': 'image/png',
          'x-content-type-options': 'nosniff',
        },
      });
      expect(JSON.stringify(content)).not.toContain('Bearer');
      const rejected = await contentOperation.handler(
        request({ authorization: 'Bearer caller-b', params: { mediaId } }),
        context,
      );
      expect(rejected).toEqual({
        status: 404,
        body: { error: { code: 'social_media_not_found' } },
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

const context = {} as Parameters<
  ReturnType<typeof createSocialManagerMediaOperations>[string]['handler']
>[1];

/*** Construct one transport-neutral request without smuggling caller scope through its body. */
function request(
  input: Readonly<{ authorization: string; body?: unknown; params?: Record<string, string> }>,
) {
  return {
    body: input.body,
    headers: { authorization: input.authorization },
    method: input.body === undefined ? ('GET' as const) : ('POST' as const),
    operationId: 'projects.social.media.content',
    params: input.params ?? {},
    query: {},
  };
}

/*** Resolve an operation declaration so the test remains exact under strict indexed access. */
function operation(operations: ReturnType<typeof createSocialManagerMediaOperations>, id: string) {
  const resolved = operations[id];
  if (resolved === undefined) throw new Error(`Missing ${id}.`);
  return resolved;
}
