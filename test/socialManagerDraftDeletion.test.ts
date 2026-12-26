import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { composeAuthorizedApiRuntime } from '@ankhorage/api';
import type { InternalRestApiDefinition } from '@ankhorage/contracts/data';
import { InMemoryFlowPersistenceAdapter, InMemoryFlowRuntimeStore } from '@ankhorage/flow';
import { describe, expect, test } from 'bun:test';

import {
  createSocialManagerDraftStoreAsync,
  createSocialManagerPublicationRuntime,
  createTrustedSocialManagerHost,
} from '../src/index.js';
import type { SocialManagerPublicationDependencies } from '../src/types/socialManagerPublication.js';

const scope = { tenantId: 'tenant', projectId: 'project', environmentId: 'local' };
const author = { ...scope, actorId: 'author' };
const collaborator = { ...scope, actorId: 'collaborator' };
const content = {
  title: 'Post',
  text: 'Original',
  mediaIds: [],
  destinations: [{ connectionId: 'connection', targetId: 'page', text: 'Post', mediaIds: [] }],
};
const runAt = '2099-01-01T10:00:00.000Z';
const operations = {
  'projects.social.drafts.delete': ['delete', 'DELETE'],
  'projects.social.publications.prepare': ['create', 'POST'],
  'projects.social.publications.publish': ['create', 'POST'],
  'projects.social.publications.schedule': ['create', 'POST'],
  'projects.social.publications.history.list': ['read', 'GET'],
} as const;

describe('Social Manager draft deletion and publication', () => {
  test("refuses deletion for another actor's active run without exposing it", async () => {
    await withHostAsync(async ({ drafts, runtime, dispatchAsync }) => {
      const draft = await drafts.createAsync(scope, content);
      const { run } = await runtime.scheduleAsync(requestOf(author, draft.id));

      const refused = await dispatchAsync(collaborator, 'projects.social.drafts.delete', draft.id);
      expect(refused.status).toBe(409);
      expect(refused.body).toEqual({ error: { code: 'draft_has_active_publication' } });
      expect(await drafts.listAsync(scope)).toEqual([draft]);

      await runtime.runtime.cancelRunAsync(scope, run.id);
      expect(
        (await dispatchAsync(collaborator, 'projects.social.drafts.delete', draft.id)).status,
      ).toBe(204);
      expect(await drafts.readAsync(scope, draft.id, 1)).toEqual(draft);
      expect(
        await dispatchAsync(author, 'projects.social.publications.history.list'),
      ).toMatchObject({ body: [{ id: run.id, draftId: draft.id, title: 'Post' }] });
    });
  });

  test('ignores active runs of another environment in the same project', async () => {
    await withHostAsync(async ({ drafts, createRuntime, dispatchAsync }) => {
      const draft = await drafts.createAsync(scope, content);
      const preview = { ...scope, environmentId: 'preview' };
      await createRuntime(preview, {
        ...drafts,
        readAsync: (_scope, id, revision) => drafts.readAsync(scope, id, revision),
      }).scheduleAsync(requestOf({ ...preview, actorId: 'author' }, draft.id));

      expect((await dispatchAsync(author, 'projects.social.drafts.delete', draft.id)).status).toBe(
        204,
      );
    });
  });

  test('rejects new prepare, publish and schedule operations for a deleted draft', async () => {
    await withHostAsync(async ({ drafts, runtime, dispatchAsync }) => {
      const draft = await drafts.createAsync(scope, content);
      await dispatchAsync(author, 'projects.social.drafts.delete', draft.id);
      const selection = { draftId: draft.id, revision: 1, destinationIndex: 0 };

      for (const [operationId, body] of [
        ['projects.social.publications.prepare', { ...selection, runAt }],
        ['projects.social.publications.publish', selection],
        ['projects.social.publications.schedule', { ...selection, runAt }],
      ] as const) {
        expect(await dispatchAsync(author, operationId, undefined, body)).toMatchObject({
          status: 400,
          body: { error: { code: 'invalid_publication_request' } },
        });
      }
      expect(await runtime.runtime.listRunsAsync(scope)).toEqual([]);
    });
  });

  test('lets schedules of one draft overlap each other', async () => {
    await withHostAsync(async ({ drafts, runtime }) => {
      const draft = await drafts.createAsync(scope, content);
      const scheduled = await Promise.all([
        runtime.scheduleAsync(requestOf(author, draft.id)),
        runtime.scheduleAsync(requestOf(collaborator, draft.id)),
      ]);

      expect(new Set(scheduled.map(({ run }) => run.id)).size).toBe(2);
    });
  });

  test('never schedules and deletes one draft at the same time', async () => {
    await withHostAsync(async ({ drafts, runtime, dispatchAsync }) => {
      const draft = await drafts.createAsync(scope, content);
      const [scheduled, deleted] = await Promise.all([
        runtime.scheduleAsync(requestOf(author, draft.id)),
        dispatchAsync(collaborator, 'projects.social.drafts.delete', draft.id),
      ]);

      expect(scheduled.run.id).toBeString();
      expect(deleted.status).toBe(409);
      expect(await drafts.listAsync(scope)).toEqual([draft]);
    });
  });
});

/*** Run one scenario against a durable draft store and the released in-memory Flow adapters. */
async function withHostAsync(
  runAsync: (fixture: ReturnType<typeof createFixture>) => Promise<void>,
): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), 'social-draft-deletion-'));
  try {
    await runAsync(createFixture(await createSocialManagerDraftStoreAsync(directory)));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/*** Compose one host and its publication runtime; either test actor may call it. */
function createFixture(drafts: SocialManagerPublicationDependencies['drafts']) {
  const store = InMemoryFlowRuntimeStore();
  const createRuntime = (
    runtimeScope: typeof scope,
    runtimeDrafts: SocialManagerPublicationDependencies['drafts'],
  ) => createRuntimeWith(store, runtimeScope, runtimeDrafts);
  const runtime = createRuntime(scope, drafts);
  const dispatchAsync = async (
    caller: typeof author,
    operationId: keyof typeof operations,
    draftId?: string,
    body?: unknown,
  ) => {
    const host = createTrustedSocialManagerHost({
      appId: 'social-manager',
      scope,
      definition: createDefinition(),
      drafts,
      publication: { runtime },
      authenticateCallerAsync: async () => caller,
      authorizeCallerAsync: async () => true,
    });
    return composeAuthorizedApiRuntime(host.composition).dispatchAsync({
      operationId,
      method: operations[operationId][1],
      params: draftId === undefined ? {} : { draftId },
      query: {},
      headers: {},
      body,
    });
  };
  return { drafts, runtime, createRuntime, dispatchAsync };
}

/*** Provide an eligible publication binding; no scenario executes a provider effect. */
function createRuntimeWith(
  store: ReturnType<typeof InMemoryFlowRuntimeStore>,
  runtimeScope: typeof scope,
  drafts: SocialManagerPublicationDependencies['drafts'],
) {
  const unusedAsync = () => Promise.reject(new Error('Unexpected publication dependency call.'));
  return createSocialManagerPublicationRuntime({
    scope: runtimeScope,
    drafts,
    flow: {
      store,
      persistence: InMemoryFlowPersistenceAdapter(),
      security: {
        authorizeAsync: unusedAsync,
        createSecretAsync: unusedAsync,
        getSecretMetadataAsync: unusedAsync,
        revokeSecretAsync: unusedAsync,
      },
    },
    discovery: {
      discoverAuthorizedTargetsAsync: unusedAsync,
      resolveAuthorizedTargetAsync: async (selected) => ({
        ...selected,
        connectionStatus: 'connected',
        scopes: [],
        roles: [],
        capabilities: [{ operation: 'publish', status: 'confirmed' }],
      }),
    },
    resolveBindingAsync: async (caller) => ({
      connection: {
        ...caller,
        provider: 'facebook-login',
        connectionId: 'connection',
        accountId: 'account',
        authorizationId: 'authorization',
        authorizationRef: 'opaque-ref',
        grantedScopes: [],
        status: 'connected',
        revision: '1',
        targets: [],
      },
      target: {
        provider: 'facebook',
        accountId: 'account',
        accountType: 'page',
        destinationId: 'page',
        destinationType: 'page',
      },
      provider: {
        provider: 'facebook',
        getCapabilityAsync: async () => ({
          enabled: true,
          publishingAllowed: true,
          actions: [{ kind: 'publish', requiredScopes: [] }],
        }),
      } as never,
    }),
    resolveMediaAsync: async () => [],
    mediaPreflight: { preflightAsync: unusedAsync },
  });
}

/*** Request a future publication of the first destination of the first revision. */
function requestOf(caller: typeof author, draftId: string) {
  return { caller, draftId, revision: 1, destinationIndex: 0, runAt };
}

/*** Declare the internal endpoints the scenarios dispatch. */
function createDefinition(): InternalRestApiDefinition {
  const entries = Object.entries(operations);
  return {
    id: 'social-manager-deletion',
    origin: 'internal',
    protocol: 'rest',
    basePath: '/internal',
    endpoints: Object.fromEntries(
      entries.map(([id, [intent, method]]) => [
        id,
        { id, kind: 'http', operations: { [id]: { id, protocol: 'http', intent, method } } },
      ]),
    ),
    handlers: Object.fromEntries(
      entries.map(([id]) => [id, { operationId: id, capability: id as keyof typeof operations }]),
    ),
  };
}
