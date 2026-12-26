import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { composeAuthorizedApiRuntime } from '@ankhorage/api';
import type { InternalRestApiDefinition } from '@ankhorage/contracts/data';
import type { FlowExecutionStatus, FlowRunSnapshot } from '@ankhorage/contracts/flow';
import { InMemoryFlowPersistenceAdapter, InMemoryFlowRuntimeStore } from '@ankhorage/flow';
import { expect, test } from 'bun:test';

import {
  createSocialManagerDraftStoreAsync,
  createSocialManagerPublicationRuntime,
  createTrustedSocialManagerHost,
  listSocialManagerContentRowsAsync,
  type SocialManagerCaller,
  type SocialManagerDraft,
  type SocialManagerDraftStore,
} from '../src/index.js';

const caller: SocialManagerCaller = {
  actorId: 'actor',
  tenantId: 'tenant',
  projectId: 'project',
  environmentId: 'local',
};
const destination = {
  connectionId: 'connection',
  targetId: 'account',
  text: 'Test',
  mediaIds: [],
};
const singleDestination = {
  title: 'Test',
  text: 'Test',
  mediaIds: [],
  destinations: [destination],
};
const twoDestinations = {
  ...singleDestination,
  destinations: [destination, { ...destination, targetId: 'second' }],
};

test.each(['pending', 'running', 'waiting_for_approval', 'succeeded'] as const)(
  'omits the draft row when its exact revision is covered by a %s run',
  async (status) => {
    await withDraftsAsync(async (drafts) => {
      const draft = await drafts.createAsync(caller, singleDestination);

      const rows = await listRowsAsync(drafts, [{ runId: 'run', draft, status }]);

      expect(rows.map((row) => row.id)).toEqual(['publication:run']);
      expect(await drafts.listAsync(caller)).toEqual([draft]);
    });
  },
);

test.each(['failed', 'timed_out'] as const)(
  'lists only the editable draft after a %s run',
  async (status) => {
    await withDraftsAsync(async (drafts) => {
      const draft = await drafts.createAsync(caller, singleDestination);

      const rows = await listRowsAsync(drafts, [{ runId: 'run', draft, status }]);

      expect(rows.map((row) => row.id)).toEqual([`draft:${draft.id}`]);
    });
  },
);

test('restores only the editable draft after a cancelled run', async () => {
  await withDraftsAsync(async (drafts) => {
    const draft = await drafts.createAsync(caller, singleDestination);

    const rows = await listRowsAsync(drafts, [{ runId: 'run', draft, status: 'cancelled' }]);

    expect(rows.map((row) => row.id)).toEqual([`draft:${draft.id}`]);
  });
});

test.each(['failed', 'timed_out'] as const)(
  'lists only the newer attempt after a %s run, ordered by creation',
  async (status) => {
    await withDraftsAsync(async (drafts) => {
      const draft = await drafts.createAsync(caller, singleDestination);

      const rows = await listRowsAsync(drafts, [
        { runId: 'retry', draft, status: 'succeeded', createdAt: '2027-01-01T10:00:01.000Z' },
        { runId: 'earlier', draft, status },
      ]);

      expect(rows.map((row) => row.id)).toEqual(['publication:retry']);
    });
  },
);

test('keeps simultaneous live and succeeded runs of one destination', async () => {
  await withDraftsAsync(async (drafts) => {
    const draft = await drafts.createAsync(caller, singleDestination);

    const rows = await listRowsAsync(drafts, [
      { runId: 'published', draft, status: 'succeeded' },
      { runId: 'scheduled', draft, status: 'pending' },
      { runId: 'awaiting', draft, status: 'waiting_for_approval' },
    ]);

    expect(rows.map((row) => row.id)).toEqual([
      'publication:published',
      'publication:scheduled',
      'publication:awaiting',
    ]);
  });
});

test('keeps a publication of another destination beside the draft of a failed one', async () => {
  await withDraftsAsync(async (drafts) => {
    const draft = await drafts.createAsync(caller, twoDestinations);

    const rows = await listRowsAsync(drafts, [
      { runId: 'failed', draft, status: 'failed' },
      {
        runId: 'second',
        draft,
        destinationIndex: 1,
        status: 'succeeded',
        createdAt: '2027-01-01T10:00:01.000Z',
      },
    ]);

    expect(rows.map((row) => row.id)).toEqual([`draft:${draft.id}`, 'publication:second']);
  });
});

test('keeps a newer revision that only an older run covers', async () => {
  await withDraftsAsync(async (drafts) => {
    const draft = await drafts.createAsync(caller, singleDestination);
    await drafts.updateAsync(caller, draft.id, 1, { ...singleDestination, title: 'Revised' });

    const rows = await listRowsAsync(drafts, [{ runId: 'run', draft, status: 'succeeded' }]);

    expect(rows).toMatchObject([
      { id: `draft:${draft.id}`, revision: 2, title: 'Revised' },
      { id: 'publication:run', revision: 1, title: 'Test' },
    ]);
  });
});

test.each(['failed', 'timed_out'] as const)(
  'omits a %s run of an older revision but keeps its succeeded publication',
  async (status) => {
    await withDraftsAsync(async (drafts) => {
      const draft = await drafts.createAsync(caller, singleDestination);
      await drafts.updateAsync(caller, draft.id, 1, { ...singleDestination, title: 'Revised' });

      const rows = await listRowsAsync(drafts, [
        { runId: 'published', draft, status: 'succeeded' },
        { runId: 'attempt', draft, status, createdAt: '2027-01-01T10:00:01.000Z' },
      ]);

      expect(rows.map((row) => row.id)).toEqual([`draft:${draft.id}`, 'publication:published']);
    });
  },
);

test.each(['failed', 'timed_out'] as const)(
  'keeps a %s attempt in publication history and the post details',
  async (status) => {
    await withDraftsAsync(async (drafts) => {
      const draft = await drafts.createAsync(caller, singleDestination);
      const publications = [{ runId: 'run', draft, status }];

      const history = await readAsync(
        drafts,
        publications,
        'projects.social.publications.history.list',
      );
      const posts = await readAsync(drafts, publications, 'projects.social.drafts.list');

      expect(history).toMatchObject([{ id: 'run', status }]);
      expect(posts).toMatchObject([{ id: draft.id, publications: [{ runId: 'run', status }] }]);
    });
  },
);

test('keeps the draft row until every destination is covered', async () => {
  await withDraftsAsync(async (drafts) => {
    const draft = await drafts.createAsync(caller, twoDestinations);
    const first = { runId: 'first', draft, status: 'pending' as const };
    const second = { runId: 'second', draft, destinationIndex: 1, status: 'pending' as const };

    const partial = await listRowsAsync(drafts, [first, { ...first, runId: 'repeated' }]);
    const failed = await listRowsAsync(drafts, [first, { ...second, status: 'failed' }]);
    const full = await listRowsAsync(drafts, [first, second]);

    expect(partial.map((row) => row.id)).toContain(`draft:${draft.id}`);
    expect(failed.map((row) => row.id)).toContain(`draft:${draft.id}`);
    expect(full).toMatchObject([
      { id: 'publication:first', destinationIndex: 0 },
      { id: 'publication:second', destinationIndex: 1 },
    ]);
    expect(full).toHaveLength(2);
  });
});

test("does not let another caller's run cover the draft", async () => {
  await withDraftsAsync(async (drafts) => {
    const draft = await drafts.createAsync(caller, singleDestination);

    const rows = await listRowsAsync(drafts, [
      { runId: 'other', draft, status: 'succeeded', actorId: 'other-actor' },
    ]);

    expect(rows.map((row) => row.id)).toEqual([`draft:${draft.id}`]);
  });
});

test('refuses draft deletion while a caller-owned publication is active without cancelling it', async () => {
  await withDraftsAsync(async (drafts) => {
    const draft = await drafts.createAsync(caller, singleDestination);
    const host = createTrustedSocialManagerHost({
      appId: 'social-manager',
      scope: caller,
      definition: definitionOfOperation('projects.social.drafts.delete', 'delete', 'DELETE'),
      drafts,
      publication: {
        runtime: createFixtureRuntime(drafts, [
          { runId: 'run', draft, status: 'waiting_for_approval' },
        ]),
      },
      authenticateCallerAsync: async () => caller,
      authorizeCallerAsync: async () => true,
    });

    const response = await composeAuthorizedApiRuntime(host.composition).dispatchAsync({
      operationId: 'projects.social.drafts.delete',
      method: 'DELETE',
      params: { draftId: draft.id },
      query: {},
      headers: {},
    });

    expect(response).toMatchObject({
      status: 409,
      body: { error: { code: 'draft_has_active_publication' } },
    });
    expect(await drafts.listAsync(caller)).toEqual([draft]);
  });
});

/*** Run one scenario against an isolated durable draft store. */
async function withDraftsAsync(
  runAsync: (drafts: SocialManagerDraftStore) => Promise<void>,
): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), 'social-content-rows-'));
  try {
    await runAsync(await createSocialManagerDraftStoreAsync(directory));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

interface PublicationFixture {
  readonly actorId?: string;
  readonly createdAt?: string;
  readonly destinationIndex?: number;
  readonly draft: SocialManagerDraft;
  readonly runId: string;
  readonly status: FlowExecutionStatus;
}

/*** List Content Hub rows for exact publication fixtures. */
async function listRowsAsync(
  drafts: SocialManagerDraftStore,
  publications: readonly PublicationFixture[],
) {
  const publicationRuntime = createFixtureRuntime(drafts, publications);
  return listSocialManagerContentRowsAsync(drafts, caller, publicationRuntime, caller);
}

/*** Dispatch one authorized host read over the same publication fixtures. */
async function readAsync(
  drafts: SocialManagerDraftStore,
  publications: readonly PublicationFixture[],
  operationId: 'projects.social.drafts.list' | 'projects.social.publications.history.list',
) {
  const host = createTrustedSocialManagerHost({
    appId: 'social-manager',
    scope: caller,
    definition: definitionOfOperation(operationId, 'read', 'GET'),
    drafts,
    publication: { runtime: createFixtureRuntime(drafts, publications) },
    authenticateCallerAsync: async () => caller,
    authorizeCallerAsync: async () => true,
  });
  const response = await composeAuthorizedApiRuntime(host.composition).dispatchAsync({
    operationId,
    method: 'GET',
    params: {},
    query: {},
    headers: {},
  });
  return response.body;
}

/*** Declare the single internal read endpoint a scenario dispatches. */
function definitionOfOperation(
  operationId: `${string}.${string}`,
  intent: 'delete' | 'read',
  method: 'DELETE' | 'GET',
): InternalRestApiDefinition {
  return {
    id: 'social-manager-publications',
    origin: 'internal',
    protocol: 'rest',
    basePath: '/internal',
    endpoints: {
      [operationId]: {
        id: operationId,
        kind: 'http',
        operations: {
          [operationId]: { id: operationId, protocol: 'http', intent, method },
        },
      },
    },
    handlers: { [operationId]: { operationId, capability: operationId } },
  };
}

/*** Replace only the durable Flow reads of a publication runtime with exact fixtures. */
function createFixtureRuntime(
  drafts: SocialManagerDraftStore,
  publications: readonly PublicationFixture[],
) {
  const publicationRuntime = createPublicationRuntime(drafts);
  return {
    ...publicationRuntime,
    runtime: {
      ...publicationRuntime.runtime,
      listRunsAsync: async () => publications.map(runOf),
      getWorkflowAsync: async (scope: SocialManagerCaller, flowId: string) => {
        const publication = publications.find(({ runId }) => `social-${runId}` === flowId);
        return publication && { scope, definition: definitionOf(publication) };
      },
    },
  };
}

/*** Compose a publication runtime whose provider boundaries must stay unused by a read projection. */
function createPublicationRuntime(drafts: SocialManagerDraftStore) {
  const unusedAsync = () => Promise.reject(new Error('Unexpected publication dependency call.'));
  return createSocialManagerPublicationRuntime({
    scope: caller,
    drafts,
    flow: {
      store: InMemoryFlowRuntimeStore(),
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
      resolveAuthorizedTargetAsync: unusedAsync,
    },
    resolveBindingAsync: unusedAsync,
    resolveMediaAsync: unusedAsync,
    mediaPreflight: { preflightAsync: unusedAsync },
  });
}

/*** Describe one durable run of a publication fixture. */
function runOf({
  createdAt = '2027-01-01T10:00:00.000Z',
  runId,
  status,
}: PublicationFixture): FlowRunSnapshot {
  return {
    id: runId,
    flow: { id: `social-${runId}`, version: 1 },
    trigger: { triggerId: 'publish', kind: 'manual' },
    status,
    createdAt,
    steps: [],
  };
}

/*** Pin the fixture's draft revision and destination exactly as scheduling persists them. */
function definitionOf({ actorId, destinationIndex = 0, draft, runId }: PublicationFixture) {
  return {
    id: `social-${runId}`,
    version: 1,
    title: 'Social publication',
    triggers: [],
    edges: [],
    nodes: [
      {
        id: 'publication',
        capability: {
          providerId: '@ankhorage/projects',
          capabilityId: 'projects.social.publication.execute',
        },
        config: {
          publication: {
            kind: 'inline' as const,
            value: {
              caller: { ...caller, actorId: actorId ?? caller.actorId },
              draftId: draft.id,
              revision: draft.revision,
              destinationIndex,
              runAt: '2027-01-01T11:00:00.000Z',
              connectionRevision: '1',
              target: {
                provider: 'instagram',
                accountId: 'account',
                accountType: 'professional',
                destinationId: 'account',
                destinationType: 'account',
              },
            },
          },
        },
        ports: [],
      },
    ],
  };
}
