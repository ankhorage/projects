import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { AuthorizedTargetDescriptor, ManagedConnection } from '@ankhorage/connection';
import type { ApiRequest } from '@ankhorage/api';
import { createFastifyApiServer } from '@ankhorage/api-fastify';
import type { InternalRestApiDefinition } from '@ankhorage/contracts/data';
import {
  FlowSecurityError,
  InMemoryFlowPersistenceAdapter,
  InMemoryFlowRuntimeStore,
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
  type SocialManagerPublicationInvalidation,
} from '../src/index.js';
import { createSocialManagerPublicationCommitFeed } from '../src/features/trusted-social-manager-host/application/createSocialManagerPublicationCommitFeed.js';

const caller = {
  actorId: 'actor',
  tenantId: 'tenant',
  projectId: 'project',
  environmentId: 'local',
};
const scope = { tenantId: caller.tenantId, projectId: caller.projectId };
const scopes = ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'];
const target: SocialTargetRef = {
  provider: 'facebook',
  accountId: 'account',
  accountType: 'page',
  destinationId: 'page',
  destinationType: 'page',
};
const loaded = [
  'projects.social.content.list',
  'projects.social.publications.execution.status',
  'projects.social.publications.history.list',
] as const;
const request = (actorId: string): ApiRequest => ({
  operationId: 'subscribe',
  method: 'GET',
  params: {},
  query: {},
  headers: { authorization: actorId },
});

/*** Let the in-memory owner lookup and authorization of every committed change finish. */
const settleAsync = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/*** Compose a host over the released in-memory Flow adapters with a controllable provider and clock. */
async function createFixtureAsync(directory: string) {
  const state = {
    now: new Date('2027-01-01T10:00:00.000Z'),
    providerAvailable: true,
    permitted: new Set<string>(loaded),
    signedIn: true,
    authorizations: 0,
  };
  const store = InMemoryFlowRuntimeStore();
  const drafts = await createSocialManagerDraftStoreAsync(directory);
  const draft = await drafts.createAsync(caller, {
    title: 'Post',
    text: 'Original',
    mediaIds: [],
    destinations: [
      { connectionId: 'connection', targetId: 'page', text: 'Original', mediaIds: [] },
    ],
  });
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
  const runtime = createSocialManagerPublicationRuntime({
    scope: caller,
    drafts,
    flow: {
      store,
      persistence: InMemoryFlowPersistenceAdapter(),
      clock: { now: () => state.now },
      security: fixtureSecurity(store),
    },
    discovery: {
      discoverAuthorizedTargetsAsync: () => Promise.resolve([descriptor]),
      resolveAuthorizedTargetAsync: () => Promise.resolve(descriptor),
    },
    resolveBindingAsync: () =>
      Promise.resolve(
        state.providerAvailable ? { connection, target, provider: fixtureProvider() } : undefined,
      ),
    resolveMediaAsync: () => Promise.resolve([]),
    mediaPreflight: { preflightAsync: () => Promise.resolve({ accepted: true }) },
  });
  const host = createTrustedSocialManagerHost({
    appId: 'social-manager',
    scope: caller,
    definition: createDefinition([...loaded, 'projects.social.publications.calendar.list']),
    drafts,
    publication: { runtime },
    authenticateCallerAsync: (incoming) =>
      Promise.resolve(
        state.signedIn ? { ...caller, actorId: incoming.headers.authorization ?? '' } : undefined,
      ),
    authorizeCallerAsync: ({ operationId }) => {
      state.authorizations += 1;
      return Promise.resolve(state.permitted.has(operationId));
    },
  });
  return {
    state,
    store,
    runtime,
    host,
    /*** Schedule the fixture draft as the draft owner. */
    scheduleAsync: () =>
      runtime.scheduleAsync({ caller, draftId: draft.id, revision: 1, destinationIndex: 0 }),
    /*** Subscribe one actor and collect everything delivered to it. */
    subscribeAsync: async (actorId: string) => {
      const received: SocialManagerPublicationInvalidation[] = [];
      const source = await host.createPublicationInvalidationSourceAsync?.(request(actorId));
      const unsubscribe = source?.subscribe((invalidation) => received.push(invalidation));
      return { source, received, unsubscribe };
    },
    /*** Run the released durable worker once and deliver what it committed. */
    tickAsync: async () => {
      state.now = new Date(state.now.getTime() + 60_000);
      await runtime.runtime.runWorkerTickAsync();
      await settleAsync();
    },
  };
}

/*** Test-only permission boundary that follows the durable Flow approval decision. */
function fixtureSecurity(store: FlowRuntimeStorePort): FlowSecurityPort {
  return {
    authorizeAsync: async (operation) => {
      const runId = operation.idempotencyKey.split(':step:')[0];
      const approval = await store.getApprovalAsync(scope, `social-approval:${runId}`);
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

/*** Use the released Facebook adapter with only its transport and operation store replaced. */
function fixtureProvider() {
  const operations = new Map<string, FacebookPagesOperation>();
  return createSocialManagerProvider({
    provider: 'facebook',
    input: {
      transport: {
        requestAsync: (incoming) =>
          Promise.resolve(
            incoming.method === 'GET'
              ? {
                  status: 200,
                  body: { data: [{ id: 'page', name: 'Page', tasks: ['CREATE_CONTENT'] }] },
                }
              : { status: 200, body: { id: 'page_post' } },
          ),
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
  }).provider;
}

/*** Declare only the read handlers that bound this host's publication projections. */
function createDefinition(
  capabilities: readonly `${string}.${string}`[],
): InternalRestApiDefinition {
  return {
    id: 'social-manager',
    origin: 'internal',
    protocol: 'rest',
    basePath: '/api/social-manager',
    endpoints: Object.fromEntries(
      capabilities.map((id) => [
        id,
        {
          id,
          kind: 'http',
          path: `/${id}`,
          operations: { [id]: { id, protocol: 'http', intent: 'read', method: 'GET' } },
        },
      ]),
    ),
    handlers: Object.fromEntries(
      capabilities.map((capability) => [capability, { operationId: capability, capability }]),
    ),
  };
}

/*** Give each scenario an isolated draft directory. */
async function withFixtureAsync(
  scenarioAsync: (fixture: Awaited<ReturnType<typeof createFixtureAsync>>) => Promise<void>,
) {
  const directory = await mkdtemp(join(tmpdir(), 'social-invalidation-'));
  try {
    await scenarioAsync(await createFixtureAsync(directory));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test('announces committed scheduling, approval and asynchronous completion without state data', () =>
  withFixtureAsync(async (fixture) => {
    const owner = await fixture.subscribeAsync(caller.actorId);
    const { run } = await fixture.scheduleAsync();
    await settleAsync();
    expect(owner.received.length).toBeGreaterThan(0);
    expect(owner.received[0]).toEqual({ capabilities: loaded });

    await fixture.tickAsync();
    expect((await fixture.runtime.runtime.getRunAsync(scope, run.id))?.status).toBe(
      'waiting_for_approval',
    );
    const waiting = owner.received.length;
    await fixture.scheduleAsync();
    await fixture.tickAsync();
    await fixture.runtime.runtime.listRunsAsync(scope);
    expect(owner.received.length).toBe(waiting);

    await fixture.runtime.runtime.resolveApprovalAsync({
      scope,
      actorId: caller.actorId,
      approvalId: `social-approval:${run.id}`,
      approved: true,
    });
    await settleAsync();
    expect(owner.received.length).toBe(waiting + 1);

    await fixture.tickAsync();
    expect((await fixture.runtime.runtime.getRunAsync(scope, run.id))?.status).toBe('succeeded');
    expect(owner.received.length).toBeGreaterThan(waiting + 1);
    expect(JSON.stringify(owner.received)).not.toContain(run.id);
    expect(JSON.stringify(owner.received)).not.toContain(caller.actorId);
  }));

test('announces rejection once and nothing for a repeated decision', () =>
  withFixtureAsync(async (fixture) => {
    const { run } = await fixture.scheduleAsync();
    await settleAsync();
    const owner = await fixture.subscribeAsync(caller.actorId);
    const decision = {
      scope,
      actorId: caller.actorId,
      approvalId: `social-approval:${run.id}`,
      approved: false,
    };
    await fixture.runtime.runtime.resolveApprovalAsync(decision);
    await fixture.runtime.runtime.resolveApprovalAsync(decision);
    await settleAsync();
    expect(owner.received).toHaveLength(1);
  }));

test('announces cancellation once and stops after unsubscribe', () =>
  withFixtureAsync(async (fixture) => {
    const first = await fixture.scheduleAsync();
    const owner = await fixture.subscribeAsync(caller.actorId);
    await settleAsync();
    owner.received.length = 0;
    await fixture.runtime.runtime.cancelRunAsync(scope, first.run.id);
    await fixture.runtime.runtime.cancelRunAsync(scope, first.run.id);
    await settleAsync();
    expect(owner.received).toHaveLength(1);
    owner.unsubscribe?.();
    fixture.state.now = new Date('2027-01-01T11:00:00.000Z');
    await fixture.runtime.runtime.retryRunAsync(scope, first.run.id);
    await settleAsync();
    expect(owner.received).toHaveLength(1);
  }));

test('announces asynchronous execution failure', () =>
  withFixtureAsync(async (fixture) => {
    const { run } = await fixture.scheduleAsync();
    await fixture.runtime.runtime.resolveApprovalAsync({
      scope,
      actorId: caller.actorId,
      approvalId: `social-approval:${run.id}`,
      approved: true,
    });
    fixture.state.providerAvailable = false;
    const owner = await fixture.subscribeAsync(caller.actorId);
    await fixture.tickAsync();
    await fixture.tickAsync();
    const beforeTerminal = owner.received.length;
    await fixture.tickAsync();
    expect((await fixture.runtime.runtime.getRunAsync(scope, run.id))?.status).toBe('failed');
    expect(owner.received.length).toBeGreaterThan(beforeTerminal);
  }));

test('notifies only the authorized owner and rechecks authorization for every delivery', () =>
  withFixtureAsync(async (fixture) => {
    const owner = await fixture.subscribeAsync(caller.actorId);
    const other = await fixture.subscribeAsync('other-actor');
    const { run } = await fixture.scheduleAsync();
    await settleAsync();
    expect(owner.received.length).toBeGreaterThan(0);
    expect(other.received).toHaveLength(0);

    owner.received.length = 0;
    fixture.state.permitted = new Set(['projects.social.publications.history.list']);
    await fixture.runtime.runtime.resolveApprovalAsync({
      scope,
      actorId: caller.actorId,
      approvalId: `social-approval:${run.id}`,
      approved: true,
    });
    await settleAsync();
    expect(owner.received).toEqual([
      { capabilities: ['projects.social.publications.history.list'] },
    ]);

    owner.received.length = 0;
    fixture.state.signedIn = false;
    await fixture.runtime.runtime.cancelRunAsync(scope, run.id);
    await settleAsync();
    expect(owner.received).toHaveLength(0);
    expect((await fixture.subscribeAsync(caller.actorId)).source).toBeUndefined();
    fixture.state.signedIn = true;
    fixture.state.permitted = new Set();
    expect((await fixture.subscribeAsync(caller.actorId)).source).toBeUndefined();
  }));

test('streams authorized invalidations over Fastify and disposes on disconnect', () =>
  withFixtureAsync(async (fixture) => {
    const server = createFastifyApiServer({ forceCloseConnections: true });
    try {
      await fixture.host.registerFastifyAsync(server, { prefix: '/host' });
      const address = await server.listen({ host: '127.0.0.1', port: 0 });
      const url = `${address}/host/api/social-manager/subscriptions/projects.social.publications.invalidation`;
      const headers = { authorization: caller.actorId };
      const client = new AbortController();
      const pending = fetch(url, { headers, signal: client.signal });
      await Bun.sleep(100);
      await fixture.scheduleAsync();
      const response = await pending;
      expect(response.headers.get('content-type')).toBe('text/event-stream; charset=utf-8');
      const chunk = await response.body?.getReader().read();
      expect(new TextDecoder().decode(chunk?.value)).toStartWith(
        `event: invalidation\ndata: ${JSON.stringify({ capabilities: loaded })}\n\n`,
      );

      client.abort();
      await Bun.sleep(100);
      const authorizations = fixture.state.authorizations;
      await fixture.tickAsync();
      expect(fixture.state.authorizations).toBe(authorizations);

      fixture.state.permitted = new Set();
      expect((await fetch(url, { headers })).status).toBe(403);
      fixture.state.permitted = new Set(loaded);
      fixture.state.signedIn = false;
      expect((await fetch(url, { headers })).status).toBe(403);
    } finally {
      await server.close();
    }
  }));

test('announces nothing for a transition that did not commit', async () => {
  const feed = createSocialManagerPublicationCommitFeed(InMemoryFlowRuntimeStore(), caller);
  const owners: string[] = [];
  feed.subscribe((owner) => owners.push(owner.actorId));
  const transitioned = await feed.store.transitionRunAsync({
    scope,
    expectedStatus: 'pending',
    run: {
      id: 'missing',
      flow: { id: 'social-missing', version: 1 },
      createdAt: '2027-01-01T10:00:00.000Z',
      status: 'cancelled',
      steps: [],
      trigger: { kind: 'manual', triggerId: 'publish' },
    },
    event: {
      id: 0,
      runId: 'missing',
      timestamp: '2027-01-01T10:00:00.000Z',
      type: 'run_cancelled',
    },
  });
  await settleAsync();
  expect(transitioned).toBe(false);
  expect(owners).toHaveLength(0);
});
