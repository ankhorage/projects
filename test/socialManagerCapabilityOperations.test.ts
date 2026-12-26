import type { ApiHandler, ApiRequest } from '@ankhorage/api';
import type { ManagedConnection } from '@ankhorage/connection';
import type {
  SocialAnalyticsAdapter,
  SocialAnalyticsQuery,
  SocialMediaRef,
  SocialProviderPort,
  SocialTargetRef,
} from '@ankhorage/social';
import { expect, test } from 'bun:test';

import { createSocialManagerCapabilityOperations } from '../src/features/trusted-social-manager-host/composition/createSocialManagerCapabilityOperations.js';
import type { SocialManagerDraft, SocialManagerDraftStore } from '../src/types/socialManager.js';
import type { SocialManagerPublicationBinding } from '../src/types/socialManagerPublication.js';

const caller = {
  actorId: 'actor',
  tenantId: 'tenant',
  projectId: 'project',
  environmentId: 'local',
};
const target: SocialTargetRef = {
  provider: 'facebook',
  accountId: 'account',
  accountType: 'page',
  destinationId: 'page',
  destinationType: 'page',
};
const media: readonly SocialMediaRef[] = [
  { mediaId: 'image', kind: 'image', contentType: 'image/jpeg', byteLength: 10 },
];

test('prepares an immutable preview and preserves published analytics provenance and units', async () => {
  const operations = createSocialManagerCapabilityOperations(fixtureInput(), () => caller);
  const previewOperation = operations['projects.social.preview.prepare'];
  const analyticsOperation = operations['projects.social.analytics.retrieve'];
  if (!previewOperation || !analyticsOperation)
    throw new Error('Capability operation is unavailable.');
  const preview = await invokeAsync(previewOperation.handler, {
    operationId: 'projects.social.preview.prepare',
    method: 'POST',
    params: {},
    query: {},
    headers: {},
    body: { draftId: 'draft', revision: 1, destinationIndex: 0 },
  });
  expect(preview).toMatchObject({
    body: { draftId: 'draft', revision: 1, target, media },
  });
  const analytics = await invokeAsync(analyticsOperation.handler, {
    operationId: 'projects.social.analytics.retrieve',
    method: 'POST',
    params: {},
    query: {},
    headers: {},
    body: {
      draftId: 'draft',
      revision: 1,
      destinationIndex: 0,
      providerMetricIds: ['post_impressions'],
      maximumAgeMs: 1_000,
    },
  });
  expect(analytics).toMatchObject({
    body: [
      {
        provenance: { tenantId: 'tenant', provider: 'facebook', accountId: 'account' },
        metric: { providerMetricId: 'post_impressions', meaning: 'Organic post impressions' },
        availability: { kind: 'available', value: 42 },
      },
    ],
  });
});

test('serves account analytics for an owned discovered destination without reading drafts', async () => {
  const input = fixtureInput();
  const operations = createSocialManagerCapabilityOperations(
    { ...input, drafts: { ...input.drafts, readAsync: () => Promise.reject(new Error('Draft.')) } },
    () => caller,
  );
  const selection = { connectionId: 'connection', targetId: 'page' };

  const capabilities = await analyticsAsync(operations, 'capabilities', {
    ...selection,
    providerMetricIds: 'page_impressions,page_engaged_users',
  });
  const retrieved = await analyticsAsync(operations, 'retrieve', {
    ...selection,
    providerMetricIds: ['page_impressions'],
    maximumAgeMs: 1_000,
  });

  expect(capabilities).toMatchObject({
    body: [
      { metric: { providerMetricId: 'page_impressions', unit: 'count' } },
      { metric: { providerMetricId: 'page_engaged_users', unit: 'count' } },
    ],
  });
  expect(retrieved).toMatchObject({
    body: [
      {
        provenance: { accountId: 'account', targetId: 'page' },
        window: { startedAt: '2026-12-02T00:00:00.000Z', endedAt: '2026-12-02T00:00:00.000Z' },
        freshness: 'fresh',
      },
    ],
  });
});

test('rejects malformed, mixed, undiscovered, and foreign analytics selections', async () => {
  const operations = createSocialManagerCapabilityOperations(fixtureInput(), () => caller);
  const foreign = createSocialManagerCapabilityOperations(fixtureInput(), () => ({
    ...caller,
    actorId: 'other',
  }));
  const metrics = { providerMetricIds: ['page_impressions'] };
  const account = { connectionId: 'connection', targetId: 'page', ...metrics };
  const publication = { draftId: 'draft', revision: 1, destinationIndex: 0, ...metrics };

  for (const body of [
    { ...account, contentId: 'post' },
    { ...account, draftId: 'draft' },
    { connectionId: 'connection', ...metrics },
    { ...publication, contentId: ' ' },
  ])
    expect(await analyticsAsync(operations, 'capabilities', body)).toMatchObject({ status: 400 });
  for (const body of [
    { ...account, targetId: 'undiscovered' },
    { ...account, connectionId: 'other' },
  ])
    expect(await analyticsAsync(operations, 'capabilities', body)).toMatchObject({ status: 404 });
  for (const body of [account, publication])
    expect(await analyticsAsync(foreign, 'capabilities', body)).toMatchObject({ status: 404 });
});

test('reports rejected provider data as unavailable without repairing it', async () => {
  const input = fixtureInput();
  const operations = createSocialManagerCapabilityOperations(
    {
      ...input,
      resolveAccountAnalyticsBindingAsync: async () => {
        const binding = await input.resolveAccountAnalyticsBindingAsync();
        const retrieveAsync = () => Promise.reject(new Error('Provider detail.'));
        return { ...binding, analytics: { ...binding.analytics, retrieveAsync } };
      },
    },
    () => caller,
  );

  expect(
    await analyticsAsync(operations, 'retrieve', {
      connectionId: 'connection',
      targetId: 'page',
      providerMetricIds: ['page_impressions'],
      maximumAgeMs: 0,
    }),
  ).toEqual({ status: 502, body: { error: { code: 'social_analytics_unavailable' } } });
});

test('passes the reporting window and only the trusted authorization to Social', async () => {
  const input = fixtureInput();
  const queries: SocialAnalyticsQuery[] = [];
  const operations = createSocialManagerCapabilityOperations(
    {
      ...input,
      resolveAccountAnalyticsBindingAsync: async () => {
        const binding = await input.resolveAccountAnalyticsBindingAsync();
        const retrieveAsync = (query: SocialAnalyticsQuery) => {
          queries.push(query);
          return binding.analytics.retrieveAsync(query);
        };
        return { ...binding, analytics: { ...binding.analytics, retrieveAsync } };
      },
    },
    () => caller,
  );
  const window = { startedAt: '2026-12-01T00:00:00.000Z', endedAt: '2026-12-02T00:00:00.000Z' };

  await analyticsAsync(operations, 'retrieve', {
    connectionId: 'connection',
    targetId: 'page',
    providerMetricIds: ['page_impressions'],
    maximumAgeMs: 0,
    window: { ...window, timeZone: 'ignored' },
    authorizationRef: 'client-reference',
  });

  expect(queries).toHaveLength(1);
  expect(queries[0]?.window).toEqual(window);
  expect(queries[0]?.authorizationRef).toBe('authorization-ref');
});

test('rejects a malformed or reversed reporting window', async () => {
  const operations = createSocialManagerCapabilityOperations(fixtureInput(), () => caller);

  for (const window of [
    'last-week',
    { startedAt: '2026-12-01T00:00:00.000Z' },
    { startedAt: 'yesterday', endedAt: '2026-12-02T00:00:00.000Z' },
    { startedAt: '2026-12-02T00:00:00.000Z', endedAt: '2026-12-01T00:00:00.000Z' },
  ])
    expect(
      await analyticsAsync(operations, 'retrieve', {
        connectionId: 'connection',
        targetId: 'page',
        providerMetricIds: ['page_impressions'],
        maximumAgeMs: 0,
        window,
      }),
    ).toMatchObject({ status: 400 });
});

/*** Invoke one analytics operation with its selection in the transport position its method uses. */
function analyticsAsync(
  operations: ReturnType<typeof createSocialManagerCapabilityOperations>,
  kind: 'capabilities' | 'retrieve',
  values: Record<string, unknown>,
) {
  const operationId = `projects.social.analytics.${kind}`;
  const operation = operations[operationId];
  if (!operation) throw new Error('Analytics operation is unavailable.');
  return invokeAsync(operation.handler, {
    operationId,
    method: operation.method,
    params: {},
    query: operation.method === 'GET' ? (values as ApiRequest['query']) : {},
    headers: {},
    body: operation.method === 'POST' ? values : undefined,
  });
}

/*** Invoke a host operation through its API handler boundary with the unused handler context omitted. */
function invokeAsync(handler: ApiHandler, request: ApiRequest) {
  return Promise.resolve(handler(request, undefined as never));
}

/*** Build only trusted host boundaries; no provider account or network request is used by this unit test. */
function fixtureInput() {
  const draft: SocialManagerDraft = {
    id: 'draft',
    revision: 1,
    createdAt: '2026-12-02T00:00:00.000Z',
    updatedAt: '2026-12-02T00:00:00.000Z',
    content: {
      title: 'Post',
      text: 'Ready',
      mediaIds: ['image'],
      destinations: [
        { connectionId: 'connection', targetId: 'page', text: 'Ready', mediaIds: ['image'] },
      ],
    },
  };
  const provider: SocialProviderPort = {
    provider: 'facebook',
    getCapabilityAsync: () =>
      Promise.resolve({
        provider: 'facebook',
        accountType: 'page',
        destinationType: 'page',
        enabled: true,
        publishingAllowed: true,
        actions: [{ kind: 'publish', requiredScopes: [] }],
        contentTypes: ['image'],
        media: [{ kind: 'image', contentTypes: ['image/jpeg'], maxByteLength: 100 }],
        maxTextLength: 2_200,
      }),
    reconcileAsync: () => Promise.reject(new Error('Not used.')),
    executeAsync: () => Promise.reject(new Error('Not used.')),
  };
  const analytics: SocialAnalyticsAdapter = {
    getCapabilitiesAsync: (query) =>
      Promise.resolve(
        query.providerMetricIds.map((providerMetricId) => ({
          provenance: query.provenance,
          metric: { providerMetricId, meaning: 'Organic post impressions', unit: 'count' as const },
          availability: { kind: 'supported' as const },
        })),
      ),
    retrieveAsync: (query) =>
      Promise.resolve(
        query.providerMetricIds.map((providerMetricId) => ({
          provenance: query.provenance,
          metric: { providerMetricId, meaning: 'Organic post impressions', unit: 'count' as const },
          window: { startedAt: '2026-12-02T00:00:00.000Z', endedAt: '2026-12-02T00:00:00.000Z' },
          retrievedAt: '2026-12-02T00:00:00.000Z',
          availability: { kind: 'available' as const, value: 42 },
        })),
      ),
  };
  const binding: SocialManagerPublicationBinding = {
    provider,
    target,
    connection: fixtureConnection(),
  };
  const drafts: SocialManagerDraftStore = {
    createAsync: () => Promise.reject(new Error('Not used.')),
    deleteAsync: () => Promise.reject(new Error('Not used.')),
    listAsync: () => Promise.resolve([draft]),
    readAsync: (_scope, id, revision) =>
      Promise.resolve(id === 'draft' && revision === 1 ? draft : undefined),
    updateAsync: () => Promise.reject(new Error('Not used.')),
    isMediaReferencedAsync: () => Promise.resolve(false),
  };
  return {
    drafts,
    resolveBindingAsync: () => Promise.resolve(binding),
    resolveAnalyticsBindingAsync: () => Promise.resolve({ ...binding, analytics }),
    resolveAccountAnalyticsBindingAsync: () => Promise.resolve({ ...binding, analytics }),
    resolveMediaAsync: () => Promise.resolve(media),
    now: () => '2026-12-02T00:00:00.000Z',
  };
}

/*** Supply a complete caller-bound connection because the operation composes only trusted boundaries. */
function fixtureConnection(): ManagedConnection {
  return {
    ...caller,
    provider: 'facebook-login',
    connectionId: 'connection',
    accountId: 'account',
    authorizationId: 'authorization',
    authorizationRef: 'authorization-ref',
    grantedScopes: [],
    status: 'connected',
    revision: '1',
    targets: [
      {
        ...caller,
        provider: 'facebook-login',
        connectionId: 'connection',
        accountId: 'account',
        targetId: 'page',
        connectionStatus: 'connected',
        roles: [],
        scopes: [],
        capabilities: [],
      },
    ],
  };
}
