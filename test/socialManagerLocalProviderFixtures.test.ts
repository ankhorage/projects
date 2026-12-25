import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { DelegatedAuthorizationAttempt } from '@ankhorage/connection';
import {
  retrieveSocialAnalyticsAsync,
  type SocialActionCommand,
  type SocialProviderPort,
  type SocialTargetRef,
} from '@ankhorage/social';
import { expect, test } from 'bun:test';

import { createSocialOperationStoresAsync } from '../src/features/trusted-social-manager-host/adapters/createSocialOperationStoresAsync.js';
import { createSocialManagerLocalProviderFixtures } from '../src/features/trusted-social-manager-host/composition/createSocialManagerLocalProviderFixtures.js';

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
