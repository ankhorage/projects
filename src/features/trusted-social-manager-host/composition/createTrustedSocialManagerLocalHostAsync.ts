import { join } from 'node:path';

import { FileFlowPersistenceAdapter, FileFlowRuntimeStore } from '@ankhorage/flow';
import type { SocialMediaRef, SocialTargetRef } from '@ankhorage/social';

import type {
  SocialManagerCaller,
  SocialManagerDestination,
} from '../../../types/socialManager.js';
import type { SocialManagerPublicationBinding } from '../../../types/socialManagerPublication.js';
import { createSocialManagerMediaPreflight } from '../adapters/createSocialManagerMediaPreflight.js';
import { loadCallerConnectionAsync } from '../adapters/loadCallerConnectionAsync.js';

import type { createSocialManagerLocalProviderFixtures } from './createSocialManagerLocalProviderFixtures.js';
import type { createTrustedSocialManagerFileSystemPersistenceAsync } from './createTrustedSocialManagerFileSystemPersistenceAsync.js';
import { createTrustedSocialManagerHostAsync } from './createTrustedSocialManagerHost.js';
import type { CreateTrustedSocialManagerLocalServerAsyncInput } from './createTrustedSocialManagerLocalServerAsync.js';
import { targetForConnection } from './targetForConnection.js';

type LocalHostInput = Readonly<{
  fixtures: ReturnType<typeof createSocialManagerLocalProviderFixtures>;
  input: CreateTrustedSocialManagerLocalServerAsyncInput;
  persistence: Awaited<ReturnType<typeof createTrustedSocialManagerFileSystemPersistenceAsync>>;
  now: () => string;
}>;

/*** Compose a local host from the durable stores and deterministic provider fixtures selected by the loopback server. */
export async function createTrustedSocialManagerLocalHostAsync({
  input,
  persistence,
  fixtures,
  now,
}: LocalHostInput) {
  const resolveBindingAsync = createBindingResolver(persistence.connection, fixtures, input.caller);
  const resolveMediaAsync = createMediaResolver(persistence.media);
  return createTrustedSocialManagerHostAsync({
    appId: input.appId,
    scope: input.scope,
    definition: input.definition,
    drafts: persistence.drafts,
    connection: createConnectionDependencies(persistence, fixtures, now),
    media: {
      store: persistence.media,
      isReferencedAsync: (caller, mediaId) =>
        persistence.drafts.isMediaReferencedAsync(caller, mediaId),
    },
    capabilities: createCapabilityDependencies(
      persistence,
      fixtures,
      resolveBindingAsync,
      resolveMediaAsync,
      now,
    ),
    publication: createPublicationDependencies(
      input,
      persistence,
      fixtures,
      resolveBindingAsync,
      resolveMediaAsync,
    ),
    authenticateCallerAsync: (request) =>
      Promise.resolve(
        request.headers.authorization === `Bearer ${input.development.token}`
          ? input.caller
          : undefined,
      ),
    authorizeCallerAsync: () => Promise.resolve(true),
  });
}

/*** Bind the released Connection lifecycle implementation to its durable local store and deterministic fixture ports. */
function createConnectionDependencies(
  persistence: LocalHostInput['persistence'],
  fixtures: LocalHostInput['fixtures'],
  now: LocalHostInput['now'],
) {
  return {
    store: persistence.connection,
    authorization: fixtures.authorization,
    authorizationProvenance: 'local-fixture' as const,
    now,
    healthAsync: fixtures.healthAsync,
    revocation: fixtures.revocation,
  };
}

/*** Bind capability queries to the same server-resolved target and immutable media paths as publication. */
function createCapabilityDependencies(
  persistence: LocalHostInput['persistence'],
  fixtures: LocalHostInput['fixtures'],
  resolveBindingAsync: ReturnType<typeof createBindingResolver>,
  resolveMediaAsync: ReturnType<typeof createMediaResolver>,
  now: LocalHostInput['now'],
) {
  const resolveAnalyticsBindingAsync = async (
    caller: SocialManagerCaller,
    destination: Pick<SocialManagerDestination, 'connectionId' | 'targetId'>,
  ) => {
    const binding = await resolveBindingAsync(caller, destination);
    return binding === undefined
      ? undefined
      : { ...binding, analytics: analyticsFor(fixtures, binding.target) };
  };
  return {
    drafts: persistence.drafts,
    resolveBindingAsync,
    resolveAnalyticsBindingAsync,
    resolveAccountAnalyticsBindingAsync: resolveAnalyticsBindingAsync,
    resolveMediaAsync,
    now,
  };
}

/*** Bind one durable Flow runtime to publication, security, provider discovery, and fixture-only media validation. */
function createPublicationDependencies(
  input: LocalHostInput['input'],
  persistence: LocalHostInput['persistence'],
  fixtures: LocalHostInput['fixtures'],
  resolveBindingAsync: ReturnType<typeof createBindingResolver>,
  resolveMediaAsync: ReturnType<typeof createMediaResolver>,
) {
  return {
    scope: input.scope,
    drafts: persistence.drafts,
    flow: {
      store: FileFlowRuntimeStore(join(input.dataDirectory, 'social-flow-runtime.json')),
      persistence: FileFlowPersistenceAdapter(join(input.dataDirectory, 'social-flow-worker.json')),
    },
    security: {
      directory: input.dataDirectory,
      grants: [
        {
          actorId: input.caller.actorId,
          capability: 'projects.social.publication.execute',
          tenantId: input.scope.tenantId,
          projectId: input.scope.projectId,
          environment: input.scope.environmentId,
        },
      ],
      audit: { writeAsync: () => Promise.resolve(undefined) },
      rateLimit: { acquireAsync: () => Promise.resolve(true) },
      secretStore: createDevelopmentSecretStore(),
    },
    discovery: persistence.connection.targetDiscovery,
    resolveBindingAsync,
    resolveMediaAsync,
    mediaPreflight: createSocialManagerMediaPreflight(persistence.media, (command) =>
      providerFor(fixtures, command.target).getCapabilityAsync(command.target),
    ),
  };
}

/*** Resolve a caller-owned durable connection and provider-specific target without accepting target details from HTTP. */
function createBindingResolver(
  store: LocalHostInput['persistence']['connection'],
  fixtures: LocalHostInput['fixtures'],
  configuredCaller: SocialManagerCaller,
): (
  caller: SocialManagerCaller,
  destination: Pick<SocialManagerDestination, 'connectionId' | 'targetId'>,
) => Promise<SocialManagerPublicationBinding | undefined> {
  return async (caller, destination) => {
    if (!sameCaller(caller, configuredCaller)) return undefined;
    const connection = await loadCallerConnectionAsync(store, caller, destination.connectionId);
    const target = connection && targetForConnection(connection, destination.targetId);
    return connection && target
      ? { connection, target, provider: providerFor(fixtures, target) }
      : undefined;
  };
}

/*** Load immutable caller-owned media and retain the exact order requested by the stored draft. */
function createMediaResolver(
  media: LocalHostInput['persistence']['media'],
): (
  caller: SocialManagerCaller,
  mediaIds: readonly string[],
) => Promise<readonly SocialMediaRef[]> {
  return async (caller, mediaIds) => {
    const items = await Promise.all(mediaIds.map((mediaId) => media.loadAsync(caller, mediaId)));
    return items.flatMap((item) => (item === undefined ? [] : [item.media]));
  };
}

/*** Select exactly one local provider fixture from the server-resolved target provider. */
function providerFor(fixtures: LocalHostInput['fixtures'], target: SocialTargetRef) {
  switch (target.provider) {
    case 'facebook':
      return fixtures.providers.facebook;
    case 'instagram':
      return fixtures.providers.instagram;
    case 'linkedin':
      return fixtures.providers.linkedin;
    case 'pinterest':
      return fixtures.providers.pinterest;
    default:
      throw new Error('Social Manager provider is unsupported.');
  }
}

/*** Select analytics from the same server-resolved provider as publication. */
function analyticsFor(fixtures: LocalHostInput['fixtures'], target: SocialTargetRef) {
  switch (target.provider) {
    case 'facebook':
      return fixtures.analytics.facebook;
    case 'instagram':
      return fixtures.analytics.instagram;
    case 'linkedin':
      return fixtures.analytics.linkedin;
    case 'pinterest':
      return fixtures.analytics.pinterest;
    default:
      throw new Error('Social Manager analytics provider is unsupported.');
  }
}

/*** Compare every server-owned scope and actor field before reusing a configured development caller. */
function sameCaller(left: SocialManagerCaller, right: SocialManagerCaller): boolean {
  return (
    left.tenantId === right.tenantId &&
    left.projectId === right.projectId &&
    left.environmentId === right.environmentId &&
    left.actorId === right.actorId
  );
}

/*** Provide the fixture-only empty secret boundary; local providers never request credentials. */
function createDevelopmentSecretStore() {
  const unavailable = () =>
    Promise.resolve({
      ok: false as const,
      error: {
        code: 'not_found' as const,
        message: 'Development fixtures do not store credentials.',
      },
    });
  return {
    list: unavailable,
    getMetadata: unavailable,
    create: unavailable,
    replace: unavailable,
    remove: unavailable,
    resolve: unavailable,
  };
}
