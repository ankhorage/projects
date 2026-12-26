import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ApiRequest } from '@ankhorage/api';
import type { DelegatedAuthorizationAttempt } from '@ankhorage/connection';
import {
  retrieveSocialAnalyticsAsync,
  type SocialActionCommand,
  type SocialProviderPort,
  type SocialTargetRef,
} from '@ankhorage/social';
import { expect, test } from 'bun:test';

import { createSocialOperationStoresAsync } from '../src/features/trusted-social-manager-host/adapters/createSocialOperationStoresAsync.js';
import {
  createSocialManagerCapabilityOperations,
  type SocialManagerCapabilityHostDependencies,
} from '../src/features/trusted-social-manager-host/composition/createSocialManagerCapabilityOperations.js';
import { createSocialManagerLocalProviderFixtures } from '../src/features/trusted-social-manager-host/composition/createSocialManagerLocalProviderFixtures.js';
import { targetForConnection } from '../src/features/trusted-social-manager-host/composition/targetForConnection.js';

/*** Exercise each published Social provider adapter through an explicit deterministic local protocol fixture. */
test('executes all local provider fixtures through durable published provider adapters', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'social-manager-local-fixtures-'));
  try {
    const fixtures = createSocialManagerLocalProviderFixtures({
      operations: await createSocialOperationStoresAsync(directory),
      now: () => '2027-01-01T00:00:00.000Z',
    });
    for (const [provider, target] of fixtureTargets()) {
      const decision = await fixtures.providers[provider].executeAsync(
        publishCommand(provider, target),
        `authorization:${provider}`,
      );
      expect(decision.state).toBe('completed');
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

/*** Keep local Page insights valid for the published adapter and canonical Social validation. */
test('serves local Facebook Page insights through canonical Social retrieval', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'social-manager-local-analytics-'));
  try {
    const fixtures = createSocialManagerLocalProviderFixtures({
      operations: await createSocialOperationStoresAsync(directory),
      now: () => '2027-01-01T00:00:00.000Z',
    });
    const observations = await retrieveSocialAnalyticsAsync({
      adapter: fixtures.analytics.facebook,
      query: {
        provenance: {
          tenantId: 'tenant',
          provider: 'facebook',
          accountId: 'local-account',
          targetId: 'local-account',
        },
        providerMetricIds: ['page_impressions', 'unknown_metric'],
      },
      observedAt: new Date().toISOString(),
      maximumAgeMs: 60_000,
    });
    expect(observations.map((item) => item.availability)).toEqual([
      { kind: 'available', value: 120 },
      { kind: 'unsupported' },
    ]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

/*** Serve every supported account metric through the canonical Projects analytics operation. */
test('serves local Instagram account insights through Projects analytics operations', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'social-manager-local-instagram-account-'));
  try {
    const operations = createSocialManagerCapabilityOperations(
      await instagramAccountDependenciesAsync(directory),
      () => instagramCaller,
    );
    const operation = operations['projects.social.analytics.retrieve'];
    if (!operation) throw new Error('Expected the analytics retrieval operation.');
    const window = {
      startedAt: '2026-12-01T00:00:00.000Z',
      endedAt: '2026-12-02T00:00:00.000Z',
    };

    const result = await operation.handler(
      {
        body: {
          connectionId: 'connection',
          targetId: 'local-account',
          providerMetricIds: [
            'accounts_engaged',
            'comments',
            'likes',
            'reach',
            'replies',
            'saves',
            'shares',
            'total_interactions',
            'views',
            'unknown_metric',
          ],
          maximumAgeMs: 60_000,
          window,
        },
      } as unknown as ApiRequest,
      undefined as never,
    );

    expect(result).toMatchObject({
      body: [
        { window, availability: { kind: 'available', value: 18, basis: 'estimated' } },
        { availability: { kind: 'available', value: 6 } },
        { availability: { kind: 'available', value: 34 } },
        { availability: { kind: 'available', value: 150, basis: 'estimated' } },
        { availability: { kind: 'available', value: 2 } },
        { availability: { kind: 'available', value: 5 } },
        { availability: { kind: 'available', value: 4 } },
        { availability: { kind: 'available', value: 51 } },
        { availability: { kind: 'available', value: 240 } },
        { availability: { kind: 'unsupported' } },
      ],
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

/*** Serve every supported media metric for the content the fixture itself published, and no other. */
test('serves local Instagram media insights only for locally published media', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'social-manager-local-instagram-media-'));
  try {
    const fixtures = createSocialManagerLocalProviderFixtures({
      operations: await createSocialOperationStoresAsync(directory),
      now: () => '2027-01-01T00:00:00.000Z',
    });
    const target = fixtureTargets().find(([provider]) => provider === 'instagram')?.[1];
    if (!target) throw new Error('Expected the Instagram fixture target.');
    const decision = await fixtures.providers.instagram.executeAsync(
      publishCommand('instagram', target),
      'authorization:instagram',
    );
    const publishedContentId = 'receipt' in decision ? decision.receipt?.resourceId : undefined;
    if (!publishedContentId) throw new Error('Expected a completed publication.');
    const readAsync = (contentId: string, providerMetricIds: readonly string[]) =>
      retrieveSocialAnalyticsAsync({
        adapter: fixtures.analytics.instagram,
        query: {
          provenance: {
            tenantId: 'tenant',
            provider: 'instagram',
            accountId: 'local-account',
            targetId: 'local-account',
            contentId,
          },
          providerMetricIds,
        },
        observedAt: new Date().toISOString(),
        maximumAgeMs: 60_000,
      });

    const published = await readAsync(publishedContentId, [
      'comments',
      'follows',
      'ig_reels_avg_watch_time',
      'ig_reels_video_view_total_time',
      'likes',
      'profile_visits',
      'reach',
      'saved',
      'shares',
      'total_interactions',
      'views',
    ]);
    const unpublished = await readAsync('instagram:unpublished', ['views']);

    expect(published.map((item) => item.availability)).toEqual(
      [3, 1, 4200, 336000, 21, 7, 80, 4, 2, 30, 110].map((value) =>
        value === 80
          ? { kind: 'available', value, basis: 'estimated' }
          : { kind: 'available', value },
      ),
    );
    expect(unpublished.map((item) => item.availability)).toEqual([
      { kind: 'unavailable', reason: 'provider-unavailable' },
    ]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

/*** Accept only the explicit local callback envelope and retain no OAuth credential in its result. */
test('completes only explicit local fixture authorization callbacks', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'social-manager-local-authorization-'));
  try {
    const fixtures = createSocialManagerLocalProviderFixtures({
      operations: await createSocialOperationStoresAsync(directory),
      now: () => '2027-01-01T00:00:00.000Z',
    });
    const attempt = authorizationAttempt('facebook-login');
    expect(
      await fixtures.authorization.completeAsync(attempt, {
        attemptId: attempt.attemptId,
        payload: 'invalid',
      }),
    ).toEqual({ kind: 'cancelled' });
    const completed = await fixtures.authorization.completeAsync(attempt, {
      attemptId: attempt.attemptId,
      payload: 'local-fixture:facebook-login:authorized',
    });
    expect('authorizationRef' in completed && completed.authorizationRef).toBe(
      'local:connection:facebook-login',
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

/*** Bind account analytics to a completed local Instagram authorization and the fixture adapter. */
async function instagramAccountDependenciesAsync(
  directory: string,
): Promise<SocialManagerCapabilityHostDependencies> {
  const fixtures = createSocialManagerLocalProviderFixtures({
    operations: await createSocialOperationStoresAsync(directory),
    now: () => '2027-01-01T00:00:00.000Z',
  });
  const attempt = authorizationAttempt('instagram-login');
  const completed = await fixtures.authorization.completeAsync(attempt, {
    attemptId: attempt.attemptId,
    payload: 'local-fixture:instagram-login:authorized',
  });
  if (!('authorizationRef' in completed)) throw new Error('Expected a completed authorization.');
  const connection = { ...completed, status: 'connected' as const, revision: 'local:1' };
  const target = targetForConnection(connection, 'local-account');
  if (!target) throw new Error('Expected the local Instagram account target.');
  return {
    now: () => new Date().toISOString(),
    drafts: { loadAsync: () => Promise.resolve(undefined) },
    resolveMediaAsync: () => Promise.resolve([]),
    resolveBindingAsync: () => Promise.resolve(undefined),
    resolveAnalyticsBindingAsync: () => Promise.resolve(undefined),
    resolveAccountAnalyticsBindingAsync: () =>
      Promise.resolve({
        connection,
        target,
        provider: fixtures.providers.instagram,
        analytics: fixtures.analytics.instagram,
      }),
  } as unknown as SocialManagerCapabilityHostDependencies;
}

/*** Define valid provider-native targets without pretending connection descriptors are Social targets. */
function fixtureTargets(): readonly [keyof ReturnType<typeof fixtureProviders>, SocialTargetRef][] {
  return [
    [
      'facebook',
      {
        provider: 'facebook',
        accountId: 'local-account',
        accountType: 'page',
        destinationId: 'local-account',
        destinationType: 'page',
      },
    ],
    [
      'instagram',
      {
        provider: 'instagram',
        accountId: 'local-account',
        accountType: 'business',
        destinationId: 'local-account',
        destinationType: 'instagram-account',
      },
    ],
    [
      'linkedin',
      {
        provider: 'linkedin',
        accountId: 'urn:li:person:local-social-manager',
        accountType: 'member',
        destinationId: 'urn:li:person:local-social-manager',
        destinationType: 'member',
      },
    ],
    [
      'pinterest',
      {
        provider: 'pinterest',
        accountId: 'local-account',
        accountType: 'pinterest-user',
        destinationId: 'local-board',
        destinationType: 'board',
      },
    ],
  ];
}

/*** Keep the inferred local provider map available to target fixture tuple typing. */
function fixtureProviders(): Readonly<
  Record<'facebook' | 'instagram' | 'linkedin' | 'pinterest', SocialProviderPort>
> {
  throw new Error('Type-only fixture provider map.');
}

/*** Construct one valid provider-specific publish action with the required media shape. */
function publishCommand(provider: string, target: SocialTargetRef): SocialActionCommand {
  return {
    operationKey: `operation:${provider}`,
    tenantId: 'tenant',
    actorId: 'actor',
    target,
    action: {
      kind: 'publish',
      text: 'Local fixture post',
      media: [
        { mediaId: `media:${provider}`, kind: 'image', contentType: 'image/jpeg', byteLength: 1 },
      ],
    },
  };
}

const instagramCaller = {
  tenantId: 'tenant',
  projectId: 'project',
  environmentId: 'local',
  actorId: 'actor',
};

/*** Build one pending credential-free connection attempt for the fixture authorization boundary. */
function authorizationAttempt(
  provider: DelegatedAuthorizationAttempt['provider'],
): DelegatedAuthorizationAttempt {
  return {
    tenantId: 'tenant',
    projectId: 'project',
    environmentId: 'local',
    actorId: 'actor',
    connectionId: 'connection',
    provider,
    requestedScopes: [],
    attemptId: 'attempt',
    purpose: 'connect',
    status: 'pending',
    expiresAt: '2027-01-01T01:00:00.000Z',
  };
}
