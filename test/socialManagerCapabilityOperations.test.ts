import type { ApiHandler, ApiRequest } from '@ankhorage/api';
import type { ManagedConnection } from '@ankhorage/connection';
import type {
  SocialAnalyticsAdapter,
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
    targets: [],
  };
}
