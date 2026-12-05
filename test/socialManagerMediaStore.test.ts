import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, test } from 'bun:test';

import {
  createSocialManagerMediaPreflight,
  createSocialManagerMediaStoreAsync,
} from '../src/index.js';

const caller = {
  tenantId: 'tenant-a',
  projectId: 'project-a',
  environmentId: 'local',
  actorId: 'actor-a',
};

describe('Social Manager media persistence', () => {
  test('keeps content-addressed media stable and caller-scoped across restart', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'social-manager-media-'));
    try {
      const store = await createSocialManagerMediaStoreAsync(directory);
      const upload = {
        name: 'launch.png',
        contentType: 'image/png',
        bytes: new Uint8Array([137, 80, 78, 71]),
      };
      const media = await store.uploadAsync(caller, upload);
      expect((await store.uploadAsync(caller, upload)).mediaId).toBe(media.mediaId);
      const reopened = await createSocialManagerMediaStoreAsync(directory);
      expect(await reopened.listAsync(caller)).toEqual([media]);
      expect(await reopened.loadAsync(caller, media.mediaId)).toEqual({
        media,
        bytes: upload.bytes,
      });
      expect(media.name).toBe('launch.png');
      expect(
        await reopened.readAsync({ ...caller, actorId: 'actor-b' }, media.mediaId),
      ).toBeUndefined();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test('preserves references and validates the actual provider media capability', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'social-manager-media-'));
    try {
      const store = await createSocialManagerMediaStoreAsync(directory);
      const media = await store.uploadAsync(caller, {
        contentType: 'image/png',
        bytes: new Uint8Array([137, 80, 78, 71]),
      });
      expect(await store.removeAsync(caller, media.mediaId, async () => true)).toBe('referenced');
      const preflight = createSocialManagerMediaPreflight(store, async () => ({
        provider: 'fixture',
        accountType: 'fixture-account',
        destinationType: 'fixture-destination',
        enabled: true,
        publishingAllowed: true,
        actions: [{ kind: 'publish', requiredScopes: [] }],
        contentTypes: ['image'],
        media: [{ kind: 'image', contentTypes: ['image/png'], maxByteLength: 4 }],
        maxMediaItems: 1,
      }));
      const command = {
        operationKey: 'operation-a',
        tenantId: caller.tenantId,
        actorId: caller.actorId,
        target: {
          provider: 'fixture',
          accountId: 'account-a',
          accountType: 'fixture-account',
          destinationId: 'destination-a',
          destinationType: 'fixture-destination',
        },
        action: { kind: 'publish' as const, media: [media] },
      };
      expect(await preflight.preflightAsync(command, [media])).toEqual({ accepted: true });
      expect(
        await preflight.preflightAsync(command, [{ ...media, contentType: 'image/jpeg' }]),
      ).toMatchObject({
        accepted: false,
        diagnostic: { code: 'social-media-reference-unavailable' },
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
