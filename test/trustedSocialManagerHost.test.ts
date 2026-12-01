import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { composeAuthorizedApiRuntime } from '@ankhorage/api';
import type { InternalRestApiDefinition } from '@ankhorage/contracts/data';
import { describe, expect, test } from 'bun:test';

import {
  createSocialManagerDraftStoreAsync,
  createTrustedSocialManagerHost,
} from '../src/index.js';

const scope = { tenantId: 'tenant-a', projectId: 'project-a', environmentId: 'local' };
const content = { title: 'Post', text: 'Original', mediaIds: [], destinations: [] };

describe('Social Manager draft operations', () => {
  test('preserves immutable revisions and isolates tenant/project/environment across restart', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'social-manager-'));
    try {
      const store = await createSocialManagerDraftStoreAsync(directory);
      const draft = await store.createAsync(scope, content);
      const result = await store.updateAsync(scope, draft.id, 1, {
        ...content,
        text: 'Edited',
      });
      expect(result.status).toBe('updated');
      const reopened = await createSocialManagerDraftStoreAsync(directory);
      expect(await reopened.readAsync(scope, draft.id, 1)).toEqual(draft);
      expect(await reopened.readAsync(scope, draft.id)).toMatchObject({
        revision: 2,
        content: { text: 'Edited' },
      });
      expect(await reopened.listAsync(scope)).toHaveLength(1);
      expect(await reopened.updateAsync(scope, draft.id, 1, content)).toEqual({
        status: 'conflict',
      });
      for (const other of [
        { ...scope, tenantId: 'tenant-b' },
        { ...scope, projectId: 'project-b' },
        { ...scope, environmentId: 'other' },
      ]) {
        expect(await reopened.readAsync(other, draft.id)).toBeUndefined();
        expect(await reopened.listAsync(other)).toEqual([]);
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test('requires an authenticated caller in the configured scope before draft mutation', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'social-manager-'));
    try {
      const drafts = await createSocialManagerDraftStoreAsync(directory);
      const input = {
        appId: 'social-manager',
        scope,
        definition: createDefinition(),
        drafts,
        authenticateCallerAsync: async () => ({ ...scope, actorId: 'actor-a' }),
        authorizeCallerAsync: async () => true,
      };
      const unauthorized = createTrustedSocialManagerHost({
        ...input,
        authenticateCallerAsync: async () => ({
          ...scope,
          tenantId: 'tenant-b',
          actorId: 'actor-b',
        }),
      });
      const request = {
        operationId: 'projects.social.drafts.create',
        method: 'POST' as const,
        params: {},
        query: {},
        headers: {},
        body: { ...content, tenantId: 'client-controlled', token: 'not-for-storage' },
      };
      expect(
        (await composeAuthorizedApiRuntime(unauthorized.composition).dispatchAsync(request)).status,
      ).toBe(403);
      expect(await drafts.listAsync(scope)).toEqual([]);
      const denied = createTrustedSocialManagerHost({
        ...input,
        authorizeCallerAsync: async () => false,
      });
      expect(
        (await composeAuthorizedApiRuntime(denied.composition).dispatchAsync(request)).status,
      ).toBe(403);
      const host = createTrustedSocialManagerHost(input);
      const created = await composeAuthorizedApiRuntime(host.composition).dispatchAsync(request);
      expect(created.status).toBe(201);
      expect(await drafts.listAsync(scope)).toHaveLength(1);
      expect(JSON.stringify(created.body)).not.toContain('not-for-storage');
      expect(JSON.stringify(created.body)).not.toContain('client-controlled');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

/*** Declare the exact first implemented Social Manager operation. */
function createDefinition(): InternalRestApiDefinition {
  return {
    id: 'social-manager-host',
    origin: 'internal',
    protocol: 'rest',
    basePath: '/internal',
    endpoints: {
      drafts: {
        id: 'drafts',
        kind: 'http',
        operations: {
          'projects.social.drafts.create': {
            id: 'projects.social.drafts.create',
            protocol: 'http',
            intent: 'create',
            method: 'POST',
          },
        },
      },
    },
    handlers: {
      'projects.social.drafts.create': {
        operationId: 'projects.social.drafts.create',
        capability: 'projects.social.drafts.create',
      },
    },
  };
}
