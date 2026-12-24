import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { AuthorizedTargetDescriptor, ManagedConnection } from '@ankhorage/connection';
import { composeAuthorizedApiRuntime } from '@ankhorage/api';
import type { InternalRestApiDefinition } from '@ankhorage/contracts/data';
import {
  FileFlowPersistenceAdapter,
  FileFlowRuntimeStore,
  FlowSecurityError,
  type FlowRuntimeStorePort,
  type FlowSecurityPort,
} from '@ankhorage/flow';
import type { FacebookPagesOperation, SocialTargetRef } from '@ankhorage/social';
import { expect, test } from 'bun:test';

import {
  createSocialManagerDraftStoreAsync,
  createSocialManagerProvider,
  createSocialManagerPublicationRuntime,
  createTrustedSocialManagerHost,
} from '../src/index.js';

const caller = {
  actorId: 'actor',
  tenantId: 'tenant',
  projectId: 'project',
  environmentId: 'local',
};
const scopes = ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'];
const descriptor: AuthorizedTargetDescriptor = {
  ...caller,
  provider: 'facebook-login',
  connectionId: 'connection',
  accountId: 'account',
  targetId: 'page',
  connectionStatus: 'connected',
  scopes,
  roles: ['CREATE_CONTENT'],
  capabilities: [{ operation: 'publish', status: 'confirmed' }],
};
const connection: ManagedConnection = {
  ...caller,
  provider: 'facebook-login',
  connectionId: 'connection',
  accountId: 'account',
  authorizationId: 'authorization',
  authorizationRef: 'opaque-ref',
  grantedScopes: scopes,
  status: 'connected',
  revision: '1',
  targets: [descriptor],
};
const target: SocialTargetRef = {
  provider: 'facebook',
  accountId: 'account',
  accountType: 'page',
  destinationId: 'page',
  destinationType: 'page',
};

/*** Explicit test-only permission boundary. Production security is supplied by the trusted host. */
function fixtureSecurity(store: FlowRuntimeStorePort): FlowSecurityPort {
  return {
    authorizeAsync: async (operation) => {
      const runId = operation.idempotencyKey.split(':step:')[0];
      const approval = await store.getApprovalAsync(caller, 'social-approval:' + runId);
      if (approval?.status !== 'approved')
        throw new FlowSecurityError('approval_pending', 'Approval is pending.');
      return {
        operation: { ...operation, secretRefs: [] },
        executeAsync: (callback) => callback({}),
      };
    },
    createSecretAsync: () => Promise.reject(new Error('Fixture has no secrets.')),
    getSecretMetadataAsync: () => Promise.reject(new Error('Fixture has no secrets.')),
    revokeSecretAsync: () => Promise.reject(new Error('Fixture has no secrets.')),
  };
}

/*** Exercise the real Facebook adapter with only its protocol and operation store replaced in the test. */
function fixtureProvider() {
  const effects: string[] = [];
  const operations = new Map<string, FacebookPagesOperation>();
  const { provider } = createSocialManagerProvider({
    provider: 'facebook',
    input: {
      transport: {
        requestAsync: (request) => {
          if (request.method === 'GET' && request.path === '/me/accounts')
            return Promise.resolve({
              status: 200,
              body: { data: [{ id: 'page', name: 'Page', tasks: ['CREATE_CONTENT'] }] },
            });
          if (request.method === 'POST' && request.path === '/page/feed') {
            effects.push(request.form?.message ?? '');
            return Promise.resolve({ status: 200, body: { id: 'page_post' } });
          }
          return Promise.resolve({ status: 404 });
        },
        uploadMediaAsync: () => Promise.reject(new Error('Unexpected media upload.')),
      },
      operations: {
        getAsync: (command) => Promise.resolve(operations.get(command.operationKey) ?? null),
        saveAsync: (operation) => {
          operations.set(operation.command.operationKey, operation);
          return Promise.resolve();
        },
      },
    },
  });
  return { provider, effects };
}

test('schedules an exact draft revision through Flow, restores the run and publishes only after approval', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'social-publication-'));
  try {
    const drafts = await createSocialManagerDraftStoreAsync(directory);
    const destination = {
      connectionId: 'connection',
      targetId: 'page',
      text: 'Original',
      mediaIds: [],
    };
    const content = {
      title: 'Post',
      text: 'Original',
      mediaIds: [],
      destinations: [destination, { ...destination, text: 'Original second destination' }],
    };
    const draft = await drafts.createAsync(caller, content);
    const fixture = fixtureProvider();
    let now = new Date('2027-01-01T10:00:00.000Z');
    const createRuntime = (runtimeCaller = caller) => {
      const store = FileFlowRuntimeStore(join(directory, 'runtime.json'));
      const callerConnection = { ...connection, ...runtimeCaller };
      const callerDescriptor = { ...descriptor, ...runtimeCaller };
      return createSocialManagerPublicationRuntime({
        scope: runtimeCaller,
        drafts,
        flow: {
          store,
          persistence: FileFlowPersistenceAdapter(join(directory, 'worker.json')),
          clock: { now: () => now },
          security: fixtureSecurity(store),
        },
        discovery: {
          discoverAuthorizedTargetsAsync: () => Promise.resolve([callerDescriptor]),
          resolveAuthorizedTargetAsync: () => Promise.resolve(callerDescriptor),
        },
        resolveBindingAsync: () =>
          Promise.resolve({ connection: callerConnection, target, provider: fixture.provider }),
        resolveMediaAsync: () => Promise.resolve([]),
        mediaPreflight: { preflightAsync: () => Promise.resolve({ accepted: true }) },
      });
    };
    const first = createRuntime();
    const request = {
      caller,
      draftId: draft.id,
      revision: 1,
      destinationIndex: 0,
      runAt: '2027-01-01T11:00:00.000Z',
    };
    const { runAt: _runAt, ...immediateRequest } = request;
    const immediate = await first.scheduleAsync(immediateRequest);
    now = new Date('2027-01-01T10:00:01.000Z');
    expect((await first.scheduleAsync(immediateRequest)).run.id).toBe(immediate.run.id);
    const scheduled = await first.scheduleAsync(request);
    const secondDestination = await first.scheduleAsync({
      ...request,
      destinationIndex: 1,
      runAt: '2027-01-01T11:30:00.000Z',
    });
    const otherCaller = { ...caller, actorId: 'other-actor' };
    const otherDraft = await drafts.createAsync(otherCaller, content);
    const other = await createRuntime(otherCaller).scheduleAsync({
      ...request,
      caller: otherCaller,
      draftId: otherDraft.id,
      runAt: '2027-01-01T12:00:00.000Z',
    });
    const host = createTrustedSocialManagerHost({
      appId: 'social-manager',
      scope: caller,
      definition: createCalendarDefinition([
        'projects.social.publications.calendar.list',
        'projects.social.drafts.list',
        'projects.social.content.list',
      ]),
      drafts,
      publication: { runtime: first },
      authenticateCallerAsync: async () => caller,
      authorizeCallerAsync: async () => true,
    });
    const calendar = await composeAuthorizedApiRuntime(host.composition).dispatchAsync({
      operationId: 'projects.social.publications.calendar.list',
      method: 'GET',
      params: {},
      query: {},
      headers: {},
    });
    expect(calendar).toMatchObject({
      status: 200,
      body: expect.arrayContaining([
        {
          id: immediate.run.id,
          title: 'Post',
          status: 'tentative',
          metadata: {
            provider: 'facebook',
            channel: 'page',
            mediaIds: [],
            publicationStatus: 'pending',
          },
          range: {
            allDay: false,
            start: '2027-01-01T10:00:00.000Z',
            duration: 'PT1M',
            timeZone: 'Etc/UTC',
          },
        },
        {
          id: scheduled.run.id,
          title: 'Post',
          status: 'tentative',
          metadata: {
            provider: 'facebook',
            channel: 'page',
            mediaIds: [],
            publicationStatus: 'pending',
          },
          range: {
            allDay: false,
            start: request.runAt,
            duration: 'PT1M',
            timeZone: 'Etc/UTC',
          },
        },
        {
          id: secondDestination.run.id,
          title: 'Post',
          status: 'tentative',
          metadata: {
            provider: 'facebook',
            channel: 'page',
            mediaIds: [],
            publicationStatus: 'pending',
          },
          range: {
            allDay: false,
            start: '2027-01-01T11:30:00.000Z',
            duration: 'PT1M',
            timeZone: 'Etc/UTC',
          },
        },
      ]),
    });
    expect(JSON.stringify(calendar.body)).not.toContain(other.run.id);
    expect((await first.scheduleAsync(request)).run.id).toBe(scheduled.run.id);
    await drafts.updateAsync(caller, draft.id, 1, {
      ...content,
      title: 'Post revised',
      destinations: [{ ...destination, text: 'Edited' }],
    });
    const contentHub = await composeAuthorizedApiRuntime(host.composition).dispatchAsync({
      operationId: 'projects.social.drafts.list',
      method: 'GET',
      params: {},
      query: {},
      headers: {},
    });
    expect(contentHub.status).toBe(200);
    const contentRows = contentHub.body as readonly ContentRow[];
    const contentRow = contentRows.find((row) => row.id === draft.id);
    expect(contentRow).toMatchObject({
      revision: 2,
      content: { title: 'Post revised' },
    });
    expect(contentRow?.publications).toContainEqual(
      expect.objectContaining({
        draftId: draft.id,
        revision: 1,
        title: 'Post',
        mediaIds: [],
        connectionId: 'connection',
        provider: 'facebook',
        channel: 'page',
        destination: 'page',
        destinationIndex: 0,
        plannedAt: '2027-01-01T10:00:00.000Z',
        status: 'pending',
      }),
    );
    expect(contentRow?.publications).toContainEqual(
      expect.objectContaining({
        draftId: draft.id,
        revision: 1,
        title: 'Post',
        destinationIndex: 1,
        plannedAt: '2027-01-01T11:30:00.000Z',
        status: 'pending',
      }),
    );
    expect(JSON.stringify(contentHub.body)).not.toContain('opaque-ref');
    const contentList = await composeAuthorizedApiRuntime(host.composition).dispatchAsync({
      operationId: 'projects.social.content.list',
      method: 'GET',
      params: {},
      query: {},
      headers: {},
    });
    expect(contentList.status).toBe(200);
    expect(contentList.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: `draft:${draft.id}`,
          kind: 'draft',
          draftId: draft.id,
          revision: 2,
          title: 'Post revised',
          mediaIds: [],
        }),
        expect.objectContaining({
          id: `publication:${scheduled.run.id}`,
          kind: 'publication',
          runId: scheduled.run.id,
          draftId: draft.id,
          revision: 1,
          destinationIndex: 0,
          provider: 'facebook',
          channel: 'page',
          destination: 'page',
          plannedAt: request.runAt,
          status: 'pending',
        }),
        expect.objectContaining({
          id: `publication:${secondDestination.run.id}`,
          kind: 'publication',
          runId: secondDestination.run.id,
          draftId: draft.id,
          revision: 1,
          destinationIndex: 1,
          plannedAt: '2027-01-01T11:30:00.000Z',
        }),
      ]),
    );
    expect(JSON.stringify(contentList.body)).not.toContain(other.run.id);
    await first.runtime.runWorkerTickAsync();
    expect(fixture.effects).toEqual([]);
    const reopened = createRuntime();
    now = new Date('2027-01-01T11:00:00.000Z');
    await reopened.runtime.runWorkerTickAsync();
    expect(fixture.effects).toEqual([]);
    await reopened.runtime.resolveApprovalAsync({
      scope: caller,
      actorId: 'reviewer',
      approvalId: scheduled.approvalId,
      approved: true,
    });
    now = new Date('2027-01-01T11:00:02.000Z');
    await reopened.runtime.runWorkerTickAsync();
    expect(fixture.effects).toEqual(['Original']);
    await reopened.runtime.runWorkerTickAsync();
    expect(fixture.effects).toEqual(['Original']);
    expect((await reopened.runtime.getRunAsync(caller, scheduled.run.id))?.status).toBe(
      'succeeded',
    );
    const completedContentHub = await composeAuthorizedApiRuntime(host.composition).dispatchAsync({
      operationId: 'projects.social.drafts.list',
      method: 'GET',
      params: {},
      query: {},
      headers: {},
    });
    const completedRows = completedContentHub.body as readonly ContentRow[];
    const completedPublication = completedRows
      .find((row) => row.id === draft.id)
      ?.publications.find((publication) => publication.runId === scheduled.run.id);
    expect(completedPublication).toMatchObject({
      status: 'succeeded',
      receipt: { destinationId: 'page', provider: 'facebook' },
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

type ContentRow = Readonly<{
  content: Readonly<{ title: string }>;
  id: string;
  publications: readonly Record<string, unknown>[];
  revision: number;
}>;

/*** Bind the calendar projection through the same capability and API authorization boundary as consumers. */
function createCalendarDefinition(
  operationIds: readonly SocialManagerReadOperationId[] = [
    'projects.social.publications.calendar.list',
  ],
): InternalRestApiDefinition {
  return {
    id: 'social-manager-publications',
    origin: 'internal',
    protocol: 'rest',
    basePath: '/internal',
    endpoints: Object.fromEntries(
      operationIds.map((operationId) => [
        operationId,
        {
          id: operationId,
          kind: 'http',
          operations: {
            [operationId]: {
              id: operationId,
              protocol: 'http' as const,
              intent: 'read' as const,
              method: 'GET' as const,
            },
          },
        },
      ]),
    ),
    handlers: Object.fromEntries(
      operationIds.map((operationId) => [operationId, { operationId, capability: operationId }]),
    ),
  };
}

type SocialManagerReadOperationId =
  | 'projects.social.content.list'
  | 'projects.social.drafts.list'
  | 'projects.social.publications.calendar.list';
