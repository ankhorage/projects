import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { composeAuthorizedApiRuntime } from '@ankhorage/api';
import type {
  DataOperationIntent,
  DataOperationMethod,
  InternalRestApiDefinition,
} from '@ankhorage/contracts/data';
import { describe, expect, test } from 'bun:test';

import {
  createConnectionFileSystemStoreAsync,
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

  test('deletes only the active draft projection while retaining immutable revisions', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'social-manager-'));
    try {
      const drafts = await createSocialManagerDraftStoreAsync(directory);
      const draft = await drafts.createAsync(scope, content);
      const host = createTrustedSocialManagerHost({
        appId: 'social-manager',
        scope,
        definition: createDefinition([
          { id: 'projects.social.drafts.delete', intent: 'delete', method: 'DELETE' },
        ]),
        drafts,
        authenticateCallerAsync: async () => ({ ...scope, actorId: 'actor-a' }),
        authorizeCallerAsync: async () => true,
      });
      const response = await composeAuthorizedApiRuntime(host.composition).dispatchAsync({
        operationId: 'projects.social.drafts.delete',
        method: 'DELETE',
        params: { draftId: draft.id },
        query: {},
        headers: {},
      });

      expect(response.status).toBe(204);
      expect(await drafts.listAsync(scope)).toEqual([]);
      expect(await drafts.readAsync(scope, draft.id)).toBeUndefined();
      expect(await drafts.readAsync(scope, draft.id, 1)).toEqual(draft);
      expect(await drafts.updateAsync(scope, draft.id, 1, content)).toEqual({
        status: 'not-found',
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test('binds connection lifecycle handlers to the authenticated caller rather than request identity', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'social-manager-connections-'));
    try {
      const drafts = await createSocialManagerDraftStoreAsync(directory);
      const connection = await createConnectionFileSystemStoreAsync(directory);
      const starts: string[] = [];
      const host = createTrustedSocialManagerHost({
        appId: 'social-manager',
        scope,
        definition: createDefinition([
          { id: 'projects.social.connections.list', intent: 'read', method: 'GET' },
          { id: 'projects.social.connections.connect', intent: 'create', method: 'POST' },
        ]),
        drafts,
        connection: {
          store: connection,
          now: () => '2026-12-02T00:00:00.000Z',
          authorizationProvenance: 'provider',
          authorization: {
            startAsync: async (attempt) => {
              starts.push(attempt.actorId);
              return {
                attemptId: attempt.attemptId,
                authorizationUrl: 'https://provider.example/authorize',
                expiresAt: attempt.expiresAt,
              };
            },
            completeAsync: () => Promise.reject(new Error('Not used.')),
            cancelAsync: () => Promise.resolve(),
            refreshAsync: () => Promise.reject(new Error('Not used.')),
          },
          healthAsync: () => Promise.reject(new Error('Not used.')),
          revocation: {
            provider: {
              findVerifiedEvidenceAsync: () => Promise.resolve(null),
              revokeAsync: () => Promise.resolve({ kind: 'ambiguous' as const }),
            },
            credentials: {
              removeExactCredentialAsync: () => Promise.resolve('not-found' as const),
            },
          },
        },
        authenticateCallerAsync: async () => ({ ...scope, actorId: 'actor-a' }),
        authorizeCallerAsync: async () => true,
      });
      const runtime = composeAuthorizedApiRuntime(host.composition);
      const listed = await runtime.dispatchAsync({
        operationId: 'projects.social.connections.list',
        method: 'GET',
        params: {},
        query: {},
        headers: {},
      });
      expect(listed).toMatchObject({ status: 200, body: [] });
      const started = await runtime.dispatchAsync({
        operationId: 'projects.social.connections.connect',
        method: 'POST',
        params: {},
        query: {},
        headers: {},
        body: {
          tenantId: 'other-tenant',
          actorId: 'other-actor',
          provider: 'facebook-login',
          requestedScopes: ['pages_manage_posts'],
        },
      });
      expect(started).toMatchObject({
        status: 201,
        body: { authorizationUrl: expect.any(String) },
      });
      expect(starts).toEqual(['actor-a']);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

/*** Declare the exact first implemented Social Manager operation. */
function createDefinition(
  operations: readonly DefinitionOperation[] = [
    { id: 'projects.social.drafts.create', intent: 'create' as const, method: 'POST' as const },
  ],
): InternalRestApiDefinition {
  return {
    id: 'social-manager-host',
    origin: 'internal',
    protocol: 'rest',
    basePath: '/internal',
    endpoints: Object.fromEntries(
      operations.map((operation) => [
        operation.id,
        {
          id: operation.id,
          kind: 'http',
          operations: {
            [operation.id]: {
              id: operation.id,
              protocol: 'http',
              intent: operation.intent,
              method: operation.method,
            },
          },
        },
      ]),
    ),
    handlers: Object.fromEntries(
      operations.map((operation) => [
        operation.id,
        {
          operationId: operation.id,
          capability: operation.id,
        },
      ]),
    ),
  };
}

type DefinitionOperation = Readonly<{
  id: `${string}.${string}`;
  intent: DataOperationIntent;
  method: DataOperationMethod;
}>;
