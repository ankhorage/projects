import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { AuthorizedTargetDescriptor, ManagedConnection } from '@ankhorage/connection';
import { type ApiRequest, composeAuthorizedApiRuntime } from '@ankhorage/api';
import type { InternalRestApiDefinition } from '@ankhorage/contracts/data';
import type { FlowRunSnapshot } from '@ankhorage/contracts/flow';
import {
  FileFlowPersistenceAdapter,
  FileFlowRuntimeStore,
  FlowSecurityError,
  type FlowRuntimeStorePort,
  type FlowSecurityPort,
} from '@ankhorage/flow';
import type {
  FacebookPagesOperation,
  SocialAnalyticsAdapter,
  SocialProviderPort,
  SocialTargetRef,
} from '@ankhorage/social';
import { expect, test } from 'bun:test';

import {
  createSocialManagerCapabilityOperations,
  createSocialManagerDraftStoreAsync,
  createSocialManagerProvider,
  createSocialManagerPublicationRuntime,
  createTrustedSocialManagerHost,
} from '../src/index.js';
import { createSocialManagerPublicationOperations } from '../src/features/trusted-social-manager-host/composition/createSocialManagerPublicationOperations.js';
import type { SocialManagerDraftStore } from '../src/types/socialManager.js';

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
            approvalStatus: 'pending',
            draftId: draft.id,
            revision: 1,
            destinationIndex: 0,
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
            approvalStatus: 'pending',
            draftId: draft.id,
            revision: 1,
            destinationIndex: 0,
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
            approvalStatus: 'pending',
            draftId: draft.id,
            revision: 1,
            destinationIndex: 1,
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
      receipt: { destinationId: 'page', provider: 'facebook', resourceId: 'page_post' },
    });
    const published = { draftId: draft.id, revision: 1, destinationIndex: 0 };
    const post = { ...published, contentId: 'page_post' };
    const readPostAsync = createPostAnalyticsReader(drafts, fixture.provider, reopened);
    expect(await readPostAsync(post)).toMatchObject({
      body: [{ provenance: { contentId: 'page_post', targetId: 'page' } }],
    });
    for (const unproven of [
      { ...post, contentId: 'foreign_post' },
      { ...post, destinationIndex: 1 },
    ])
      expect(await readPostAsync(unproven)).toMatchObject({ status: 404 });
    expect(await readPostAsync(post, { ...caller, actorId: 'other' })).toMatchObject({
      status: 404,
    });
    const unbacked = createPostAnalyticsReader(drafts, fixture.provider, undefined);
    expect(await unbacked(post)).toMatchObject({ status: 404 });
    expect(await unbacked(published)).toMatchObject({ body: [{}] });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('lists one current row through schedule, cancel and publish now while history stays intact', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'social-publication-'));
  try {
    const drafts = await createSocialManagerDraftStoreAsync(directory);
    const draft = await drafts.createAsync(caller, {
      title: 'Post',
      text: 'Original',
      mediaIds: [],
      destinations: [{ connectionId: 'connection', targetId: 'page', text: 'Text', mediaIds: [] }],
    });
    const fixture = fixtureProvider();
    const store = FileFlowRuntimeStore(join(directory, 'runtime.json'));
    let now = new Date('2027-01-01T00:30:00.000Z');
    const publication = createSocialManagerPublicationRuntime({
      scope: caller,
      drafts,
      flow: {
        store,
        persistence: FileFlowPersistenceAdapter(join(directory, 'worker.json')),
        clock: { now: () => now },
        security: fixtureSecurity(store),
      },
      discovery: {
        discoverAuthorizedTargetsAsync: () => Promise.resolve([descriptor]),
        resolveAuthorizedTargetAsync: () => Promise.resolve(descriptor),
      },
      resolveBindingAsync: () =>
        Promise.resolve({ connection, target, provider: fixture.provider }),
      resolveMediaAsync: () => Promise.resolve([]),
      mediaPreflight: { preflightAsync: () => Promise.resolve({ accepted: true }) },
    });
    const operationIds = [
      'projects.social.content.list',
      'projects.social.drafts.list',
      'projects.social.publications.history.list',
    ] as const;
    const host = createTrustedSocialManagerHost({
      appId: 'social-manager',
      scope: caller,
      definition: createCalendarDefinition(operationIds),
      drafts,
      publication: { runtime: publication },
      authenticateCallerAsync: async () => caller,
      authorizeCallerAsync: async () => true,
    });
    const readAsync = async (operationId: SocialManagerReadOperationId) =>
      (
        await composeAuthorizedApiRuntime(host.composition).dispatchAsync({
          operationId,
          method: 'GET',
          params: {},
          query: {},
          headers: {},
        })
      ).body;
    const request = { caller, draftId: draft.id, revision: 1, destinationIndex: 0 };

    const scheduled = await publication.scheduleAsync({
      ...request,
      runAt: '2027-01-01T02:00:00.000Z',
    });
    await publication.runtime.cancelRunAsync(caller, scheduled.run.id);
    expect(await readAsync('projects.social.content.list')).toMatchObject([
      { id: `draft:${draft.id}`, kind: 'draft' },
    ]);

    now = new Date('2027-01-01T00:59:00.000Z');
    const immediate = await publication.scheduleAsync(request);
    await publication.runtime.runWorkerTickAsync();

    const rows = await readAsync('projects.social.content.list');
    expect(rows).toHaveLength(1);
    expect(rows).toMatchObject([{ runId: immediate.run.id, status: 'waiting_for_approval' }]);
    expect(await readAsync('projects.social.publications.history.list')).toMatchObject([
      { id: scheduled.run.id, status: 'cancelled' },
    ]);
    const [current] = (await readAsync('projects.social.drafts.list')) as readonly ContentRow[];
    expect(current?.publications.map((item) => item.runId).sort()).toEqual(
      [scheduled.run.id, immediate.run.id].sort(),
    );
    expect(fixture.effects).toEqual([]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('exposes the approval decision apart from execution status in every run projection', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'social-approval-'));
  try {
    const drafts = await createSocialManagerDraftStoreAsync(directory);
    const draft = await drafts.createAsync(caller, {
      title: 'Post',
      text: 'Text',
      mediaIds: [],
      destinations: [{ connectionId: 'connection', targetId: 'page', text: 'Text', mediaIds: [] }],
    });
    const store = FileFlowRuntimeStore(join(directory, 'runtime.json'));
    const fixture = fixtureProvider();
    let now = new Date('2027-01-01T10:00:00.000Z');
    const publication = createSocialManagerPublicationRuntime({
      scope: caller,
      drafts,
      flow: {
        store,
        persistence: FileFlowPersistenceAdapter(join(directory, 'worker.json')),
        clock: { now: () => now },
        security: fixtureSecurity(store),
      },
      discovery: {
        discoverAuthorizedTargetsAsync: () => Promise.resolve([descriptor]),
        resolveAuthorizedTargetAsync: () => Promise.resolve(descriptor),
      },
      resolveBindingAsync: () =>
        Promise.resolve({ connection, target, provider: fixture.provider }),
      resolveMediaAsync: () => Promise.resolve([]),
      mediaPreflight: { preflightAsync: () => Promise.resolve({ accepted: true }) },
    });
    const operations = createSocialManagerPublicationOperations(
      { runtime: publication },
      () => caller,
      drafts,
    );
    const readAsync = async (operationId: string, runId = '') =>
      (await operations[operationId]?.handler({ params: { runId } } as never, {} as never))?.body;
    const request = { caller, draftId: draft.id, revision: 1, destinationIndex: 0 };
    const approved = await publication.scheduleAsync({
      ...request,
      runAt: '2027-01-01T11:00:00.000Z',
    });
    const rejected = await publication.scheduleAsync({
      ...request,
      runAt: '2027-01-01T12:00:00.000Z',
    });
    const cancelled = await publication.scheduleAsync({
      ...request,
      runAt: '2027-01-01T13:00:00.000Z',
    });
    expect(
      await drafts.updateAsync(caller, draft.id, 1, {
        ...draft.content,
        title: 'Post revised',
      }),
    ).toMatchObject({ status: 'updated' });
    const identity = { draftId: draft.id, revision: 1, destinationIndex: 0, title: 'Post' };
    for (const [{ approvalId }, decision] of [
      [approved, true],
      [rejected, false],
    ] as const)
      await publication.runtime.resolveApprovalAsync({
        scope: caller,
        actorId: 'reviewer',
        approvalId,
        approved: decision,
      });
    await publication.runtime.cancelRunAsync(caller, cancelled.run.id);
    now = new Date('2027-01-01T11:00:00.000Z');
    await publication.runtime.runWorkerTickAsync();

    expect(await readAsync('projects.social.publications.scheduled.list')).toMatchObject([
      { ...identity, id: rejected.run.id, status: 'pending', approvalStatus: 'rejected' },
    ]);
    expect(
      await readAsync('projects.social.publications.execution.status', rejected.run.id),
    ).toMatchObject({ status: 'pending', approvalStatus: 'rejected' });

    const history = (await readAsync(
      'projects.social.publications.history.list',
    )) as readonly FlowRunSnapshot[];
    expect(history).toHaveLength(2);
    expect(history).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ...identity,
          id: approved.run.id,
          status: 'succeeded',
          approvalStatus: 'approved',
        }),
        expect.objectContaining({ ...identity, id: cancelled.run.id, status: 'cancelled' }),
      ]),
    );
    expect(JSON.stringify(history)).not.toContain('reviewer');
    expect(fixture.effects).toEqual(['Text']);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('authorizes collaborator reads and resolution separately for one server-owned run', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'social-collaborator-'));
  try {
    const drafts = await createSocialManagerDraftStoreAsync(directory);
    const draft = await drafts.createAsync(caller, {
      title: 'Post',
      text: 'Text',
      mediaIds: [],
      destinations: [{ connectionId: 'connection', targetId: 'page', text: 'Text', mediaIds: [] }],
    });
    const store = FileFlowRuntimeStore(join(directory, 'runtime.json'));
    const fixture = fixtureProvider();
    const runtime = createSocialManagerPublicationRuntime({
      scope: caller,
      drafts,
      flow: {
        store,
        persistence: FileFlowPersistenceAdapter(join(directory, 'worker.json')),
        clock: { now: () => new Date('2027-01-01T10:00:00.000Z') },
        security: fixtureSecurity(store),
      },
      discovery: {
        discoverAuthorizedTargetsAsync: () => Promise.resolve([descriptor]),
        resolveAuthorizedTargetAsync: () => Promise.resolve(descriptor),
      },
      resolveBindingAsync: () =>
        Promise.resolve({ connection, target, provider: fixture.provider }),
      resolveMediaAsync: () => Promise.resolve([]),
      mediaPreflight: { preflightAsync: () => Promise.resolve({ accepted: true }) },
    });
    const first = await runtime.scheduleAsync({
      caller,
      draftId: draft.id,
      revision: 1,
      destinationIndex: 0,
      runAt: '2027-01-01T11:00:00.000Z',
    });
    const second = await runtime.scheduleAsync({
      caller,
      draftId: draft.id,
      revision: 1,
      destinationIndex: 0,
      runAt: '2027-01-01T12:00:00.000Z',
    });
    const collaborator = { ...caller, actorId: 'approver' };
    const decisions: unknown[] = [];
    const operations = createSocialManagerPublicationOperations(
      {
        runtime,
        decideAuthorizationAsync: (request) => {
          decisions.push(request);
          return Promise.resolve({
            effect:
              request.resource.id === first.run.id && request.action === 'social.publication.read'
                ? 'allow'
                : 'deny',
          });
        },
      },
      () => collaborator,
      drafts,
    );
    const call = (operationId: string, runId: string, body?: unknown) =>
      operations[operationId]?.handler({ params: { runId }, body } as never, {} as never);
    expect(await call('projects.social.publications.execution.status', first.run.id)).toMatchObject(
      { body: { id: first.run.id } },
    );
    expect(await call('projects.social.publications.approval.status', first.run.id)).toMatchObject({
      body: { status: 'pending' },
    });
    expect(
      await call('projects.social.publications.approval.resolve', first.run.id, { approved: true }),
    ).toMatchObject({ status: 404 });
    expect(
      await call('projects.social.publications.execution.status', second.run.id),
    ).toMatchObject({ status: 404 });
    expect(await call('projects.social.publications.cancel', first.run.id)).toMatchObject({
      status: 404,
    });
    expect(decisions).toContainEqual(
      expect.objectContaining({
        action: 'social.publication.resolve',
        principal: {
          id: collaborator.actorId,
          attributes: {
            tenantId: caller.tenantId,
            projectId: caller.projectId,
            environmentId: caller.environmentId,
          },
        },
        resource: expect.objectContaining({
          id: first.run.id,
          attributes: expect.objectContaining({
            ownerActorId: caller.actorId,
            tenantId: caller.tenantId,
            projectId: caller.projectId,
            environmentId: caller.environmentId,
            flowId: first.run.flow.id,
            flowVersion: first.run.flow.version,
          }),
        }),
      }),
    );
    expect(
      (
        await runtime.runtime.getApprovalAvailabilityAsync({
          scope: caller,
          flowId: first.run.flow.id,
          flowVersion: first.run.flow.version,
          runId: first.run.id,
          approvalId: first.approvalId,
        })
      )?.status,
    ).toBe('pending');
    const resolveOperations = createSocialManagerPublicationOperations(
      {
        runtime,
        decideAuthorizationAsync: (request) =>
          Promise.resolve({
            effect:
              request.resource.id === first.run.id &&
              request.action === 'social.publication.resolve'
                ? 'allow'
                : 'deny',
          }),
      },
      () => collaborator,
      drafts,
    );
    expect(
      await resolveOperations['projects.social.publications.execution.status']?.handler(
        { params: { runId: first.run.id } } as never,
        {} as never,
      ),
    ).toMatchObject({ status: 404 });
    expect(
      await resolveOperations['projects.social.publications.approval.resolve']?.handler(
        { params: { runId: first.run.id }, body: { approved: true, actorId: 'forged' } } as never,
        {} as never,
      ),
    ).toMatchObject({ body: { status: 'approved' } });
    expect(
      await createSocialManagerPublicationOperations({ runtime }, () => collaborator, drafts)[
        'projects.social.publications.approval.status'
      ]?.handler({ params: { runId: first.run.id } } as never, {} as never),
    ).toMatchObject({ status: 404 });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

/*** Read post analytics capabilities through the public operations with one optional receipt source. */
function createPostAnalyticsReader(
  drafts: SocialManagerDraftStore,
  provider: SocialProviderPort,
  publications: ReturnType<typeof createSocialManagerPublicationRuntime> | undefined,
) {
  const analytics: SocialAnalyticsAdapter = {
    getCapabilitiesAsync: (query) =>
      Promise.resolve(
        query.providerMetricIds.map((providerMetricId) => ({
          provenance: query.provenance,
          metric: { providerMetricId, meaning: 'Post impressions', unit: 'count' as const },
          availability: { kind: 'supported' as const },
        })),
      ),
    retrieveAsync: () => Promise.reject(new Error('Not used.')),
  };
  return async (selection: Record<string, unknown>, requester = caller) => {
    const operation = createSocialManagerCapabilityOperations(
      {
        drafts,
        now: () => '2027-01-01T12:00:00.000Z',
        resolveBindingAsync: () => Promise.resolve({ connection, target, provider }),
        resolveAnalyticsBindingAsync: () =>
          Promise.resolve({ connection, target, provider, analytics }),
        resolveMediaAsync: () => Promise.resolve([]),
      },
      () => requester,
      publications,
    )['projects.social.analytics.capabilities'];
    if (!operation) throw new Error('Analytics operation is unavailable.');
    return operation.handler(
      {
        operationId: 'projects.social.analytics.capabilities',
        method: 'GET',
        params: {},
        query: { ...selection, providerMetricIds: 'post_impressions' } as ApiRequest['query'],
        headers: {},
      },
      undefined as never,
    );
  };
}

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
  | 'projects.social.publications.calendar.list'
  | 'projects.social.publications.history.list';
