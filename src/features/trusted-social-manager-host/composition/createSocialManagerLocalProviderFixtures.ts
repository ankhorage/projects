import type {
  AuthorizationHealthSnapshot,
  ManagedConnection,
  TrustedCredentialRemovalPort,
  TrustedDelegatedAuthorizationAdapter,
  TrustedProviderRevocationPort,
} from '@ankhorage/connection';
import type {
  SocialAnalyticsAdapter,
  SocialProviderPort,
  SocialTargetRef,
} from '@ankhorage/social';

import type { SocialOperationStores } from '../adapters/createSocialOperationStoresAsync.js';

import { createSocialManagerProvider } from './createSocialManagerProvider.js';

export type SocialManagerLocalProviderFixtures = Readonly<{
  analytics: Readonly<
    Record<'facebook' | 'instagram' | 'linkedin' | 'pinterest', SocialAnalyticsAdapter>
  >;
  authorization: TrustedDelegatedAuthorizationAdapter;
  providers: Readonly<
    Record<'facebook' | 'instagram' | 'linkedin' | 'pinterest', SocialProviderPort>
  >;
  revocation: Readonly<{
    credentials: TrustedCredentialRemovalPort;
    provider: TrustedProviderRevocationPort;
  }>;
  healthAsync: (connection: ManagedConnection) => Promise<AuthorizationHealthSnapshot>;
}>;

/***
 * Compose deterministic local protocol boundaries for explicitly selected development fixtures.
 * This factory never receives credentials or network endpoints; production hosts must inject their
 * own provider boundaries instead.
 */
export function createSocialManagerLocalProviderFixtures(
  input: Readonly<{
    operations: SocialOperationStores;
    now: () => string;
  }>,
): SocialManagerLocalProviderFixtures {
  const providers = createProviders(input);
  return {
    authorization: createAuthorizationFixture(input.now),
    healthAsync: (connection) =>
      Promise.resolve({
        tenantId: connection.tenantId,
        projectId: connection.projectId,
        environmentId: connection.environmentId,
        actorId: connection.actorId,
        provider: connection.provider,
        connectionId: connection.connectionId,
        accountId: connection.accountId,
        targetId: connection.targets[0]?.targetId ?? 'local-target',
        authorizationId: connection.authorizationId,
        confirmed: connection.status === 'connected',
        providerStatus: connection.status === 'connected' ? 'active' : 'reconnect-required',
        grantedScopes: connection.grantedScopes,
      }),
    revocation: {
      provider: createRevocationProvider(),
      credentials: { removeExactCredentialAsync: () => Promise.resolve('removed' as const) },
    },
    providers: {
      facebook: providers.facebook.provider,
      instagram: providers.instagram.provider,
      linkedin: providers.linkedin.provider,
      pinterest: providers.pinterest.provider,
    },
    analytics: {
      facebook: providers.facebook.analytics,
      instagram: providers.instagram.analytics,
      linkedin: providers.linkedin.analytics,
      pinterest: providers.pinterest.analytics,
    },
  };
}

/*** Construct each published provider adapter over an explicit local-only protocol response boundary. */
function createProviders(
  input: Readonly<{ operations: SocialOperationStores; now: () => string }>,
) {
  return {
    facebook: createFacebookProvider(input.operations),
    instagram: createInstagramProvider(input.operations),
    linkedin: createLinkedinProvider(input.operations),
    pinterest: createPinterestProvider(input.operations, input.now),
  };
}

/*** Bind the published Facebook Pages adapter to deterministic Graph responses and durable operations. */
function createFacebookProvider(operations: SocialOperationStores) {
  return createSocialManagerProvider({
    provider: 'facebook',
    input: {
      operations: operations.facebookPages,
      transport: {
        requestAsync: facebookResponse,
        uploadMediaAsync: (request) =>
          Promise.resolve({ status: 200, body: { id: `media:${request.mediaId}` } }),
      },
    },
  });
}

/*** Bind the published Instagram adapter to deterministic account, media, and protocol responses. */
function createInstagramProvider(operations: SocialOperationStores) {
  return createSocialManagerProvider({
    provider: 'instagram',
    input: {
      account: { getAccountAsync: (target) => Promise.resolve(instagramAccount(target)) },
      mediaSource: {
        resolveAsync: (_command, _authorizationRef, media) =>
          Promise.resolve(
            media.map((item) => ({
              mediaId: item.mediaId,
              url: `https://social-manager.local/media/${encodeURIComponent(item.mediaId)}`,
            })),
          ),
      },
      operations: operations.instagramProfessional,
      transport: { requestAsync: instagramResponse },
    },
  });
}

/*** Resolve only a matching local Instagram professional account without storing a credential. */
function instagramAccount(target: SocialTargetRef) {
  if (target.provider !== 'instagram' || target.accountId !== target.destinationId) return null;
  if (target.accountType === 'business')
    return socialInstagramAccount(target.accountId, 'business');
  if (target.accountType === 'creator') return socialInstagramAccount(target.accountId, 'creator');
  return null;
}

/*** Construct one narrowed local Instagram account from an authenticated target identity. */
function socialInstagramAccount(accountId: string, accountType: 'business' | 'creator') {
  return {
    authorizationMode: 'instagram-login' as const,
    accountType,
    instagramAccountId: accountId,
    carouselEnabled: true,
    carouselVideoEnabled: true,
    commentsEnabled: true,
    insightsEnabled: true,
  };
}

/*** Bind the published LinkedIn adapter to deterministic authenticated transport and media source ports. */
function createLinkedinProvider(operations: SocialOperationStores) {
  return createSocialManagerProvider({
    provider: 'linkedin',
    input: {
      apiVersion: '202601',
      identity: { author: 'urn:li:person:local-social-manager', kind: 'member' },
      access: { analytics: true, commentsAndReactions: true, communityManagement: 'confirmed' },
      mediaSource: {
        loadAsync: () =>
          Promise.resolve({ owner: 'urn:li:person:local-social-manager', bytes: new Uint8Array() }),
      },
      operations: operations.linkedin,
      transport: { requestAsync: linkedinResponse },
    },
  });
}

/*** Bind the published Pinterest adapter to deterministic public-board and media resolver ports. */
function createPinterestProvider(operations: SocialOperationStores, now: () => string) {
  return createSocialManagerProvider({
    provider: 'pinterest',
    input: {
      accessTier: 'standard',
      mediaResolver: { resolveAsync: (media) => Promise.resolve(pinterestMedia(media)) },
      now,
      operations: operations.pinterest,
      transport: { requestAsync: (request) => pinterestResponse(request.path) },
    },
  });
}

/*** Resolve a local opaque Social media reference to its deterministic Pinterest source shape. */
function pinterestMedia(media: Readonly<{ kind: 'image' | 'video'; mediaId: string }>) {
  const path = `https://social-manager.local/media/${encodeURIComponent(media.mediaId)}`;
  return media.kind === 'image'
    ? { kind: 'image' as const, url: path }
    : { kind: 'video' as const, mediaId: `media:${media.mediaId}`, coverImageUrl: `${path}/cover` };
}

/*** Build deterministic credential-free delegated authorization fixtures for local development only. */
function createAuthorizationFixture(now: () => string): TrustedDelegatedAuthorizationAdapter {
  return {
    startAsync: (attempt) =>
      Promise.resolve({
        attemptId: attempt.attemptId,
        authorizationUrl: `local-fixture://social-manager/authorize/${attempt.provider}/${attempt.attemptId}`,
        expiresAt: attempt.expiresAt,
      }),
    completeAsync: (attempt, callback) =>
      Promise.resolve(
        callback.payload === localCallbackPayload(attempt.provider)
          ? completedAuthorization(attempt, now())
          : { kind: 'cancelled' },
      ),
    cancelAsync: () => Promise.resolve(),
    refreshAsync: (connection) =>
      Promise.resolve({
        kind: 'refreshed' as const,
        authorizationRef: `${connection.authorizationRef}:refreshed`,
        grantedScopes: connection.grantedScopes,
        authorizationRevision: `local:${now()}`,
      }),
  };
}

/*** Return an explicit fixture callback payload so local authorization cannot be mistaken for OAuth. */
function localCallbackPayload(provider: ManagedConnection['provider']): string {
  return `local-fixture:${provider}:authorized`;
}

/*** Construct one complete provider-confirmed local connection without representing a credential. */
function completedAuthorization(
  attempt: Parameters<TrustedDelegatedAuthorizationAdapter['completeAsync']>[0],
  now: string,
) {
  const target = fixtureTarget(attempt.provider, attempt);
  return {
    tenantId: attempt.tenantId,
    projectId: attempt.projectId,
    environmentId: attempt.environmentId,
    actorId: attempt.actorId,
    connectionId: attempt.connectionId,
    provider: attempt.provider,
    requestedScopes: attempt.requestedScopes,
    authorizationId: `local:${attempt.connectionId}`,
    authorizationRef: `local:${attempt.connectionId}:${attempt.provider}`,
    accountId: target.accountId,
    grantedScopes: fixtureScopes(attempt.provider),
    targets: [target],
    authorizationRevision: `local:${now}`,
  };
}

/*** Derive a stable local target descriptor for the selected provider protocol. */
function fixtureTarget(
  provider: ManagedConnection['provider'],
  attempt: Parameters<TrustedDelegatedAuthorizationAdapter['completeAsync']>[0],
) {
  const accountId =
    provider === 'linkedin' ? 'urn:li:person:local-social-manager' : 'local-account';
  const targetId = provider === 'pinterest' ? 'local-board' : accountId;
  return {
    tenantId: attempt.tenantId,
    projectId: attempt.projectId,
    environmentId: attempt.environmentId,
    actorId: attempt.actorId,
    provider,
    connectionId: attempt.connectionId,
    accountId,
    targetId,
    connectionStatus: 'connected' as const,
    roles: provider === 'linkedin' ? ['ADMINISTRATOR'] : ['CREATE_CONTENT'],
    scopes: fixtureScopes(provider),
    capabilities: [{ operation: 'publish', status: 'confirmed' as const }],
  };
}

/*** Declare the provider scopes represented by the deliberately local fixture protocol. */
function fixtureScopes(provider: ManagedConnection['provider']): readonly string[] {
  switch (provider) {
    case 'facebook-login':
      return ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'];
    case 'instagram-login':
      return ['instagram_business_basic', 'instagram_business_content_publishing'];
    case 'linkedin':
      return ['w_member_social'];
    case 'pinterest':
      return ['boards:read', 'pins:write', 'pins:read'];
  }
}

/*** Supply deterministic verified revocation evidence bound to the exact durable revocation operation. */
function createRevocationProvider(): TrustedProviderRevocationPort {
  return {
    findVerifiedEvidenceAsync: () => Promise.resolve(null),
    revokeAsync: (operation) =>
      Promise.resolve({
        kind: 'revoked' as const,
        evidence: { evidenceId: `local-revocation:${operation.effectId}`, operation },
      }),
  };
}

/*** Respond to only the Facebook Graph shapes exercised by the published Pages adapter. */
function facebookResponse(request: Readonly<{ method: string; path: string }>) {
  if (request.method === 'GET' && request.path === '/me/accounts')
    return Promise.resolve({
      status: 200,
      body: { data: [{ id: 'local-account', name: 'Local Page', tasks: ['CREATE_CONTENT'] }] },
    });
  return Promise.resolve({
    status: 200,
    body: { id: `facebook:${request.path.replaceAll('/', ':')}` },
  });
}

/*** Return completed local Instagram container and publication records without external transport. */
function instagramResponse(request: Readonly<{ method: string; path: string }>) {
  return Promise.resolve(
    request.method === 'GET'
      ? { status: 200, body: { status_code: 'FINISHED' } }
      : { status: 200, body: { id: `instagram:${request.path.replaceAll('/', ':')}` } },
  );
}

/*** Return the exact headers and initialization body expected by the published LinkedIn adapter. */
function linkedinResponse(request: Readonly<{ method: string; url: string }>) {
  if (request.method === 'POST' && request.url.includes('initializeUpload'))
    return Promise.resolve({
      status: 200,
      headers: {},
      body: {
        value: {
          image: 'urn:li:image:local',
          uploadUrl: 'https://social-manager.local/linkedin/upload',
          video: 'urn:li:video:local',
        },
      },
    });
  return Promise.resolve({ status: 201, headers: { 'x-restli-id': 'local-linkedin-resource' } });
}

/*** Return public local Pinterest boards and deterministic Pin records for published adapter paths. */
function pinterestResponse(path: string) {
  if (path === '/v5/boards')
    return Promise.resolve({
      status: 200,
      body: { items: [{ id: 'local-board', privacy: 'public' }] },
    });
  if (path.includes('/sections')) return Promise.resolve({ status: 200, body: { items: [] } });
  if (path === '/v5/boards/local-board')
    return Promise.resolve({ status: 200, body: { id: 'local-board', privacy: 'public' } });
  return Promise.resolve({ status: 201, body: { id: 'local-pin' } });
}
