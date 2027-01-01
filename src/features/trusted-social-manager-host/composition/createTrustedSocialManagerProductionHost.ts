import type { ApiRequest } from '@ankhorage/api';
import type { AuthorizedTargetDescriptor, ManagedConnection } from '@ankhorage/connection';
import type { ConnectionTargetDiscoveryPort } from '@ankhorage/connection';
import type {
  AuthorizationDecision,
  AuthorizationDecisionRequest,
} from '@ankhorage/contracts/authorization';
import type { InternalRestApiDefinition } from '@ankhorage/contracts/data';
import { startFlowWorkerAsync } from '@ankhorage/flow/server';
import type {
  SocialAnalyticsAdapter,
  SocialMediaRef,
  SocialProviderPort,
  SocialTargetRef,
} from '@ankhorage/social';

import type {
  SocialManagerCaller,
  SocialManagerDestination,
  SocialManagerScope,
} from '../../../types/socialManager.js';
import type { SocialManagerAnalyticsBinding } from '../../../types/socialManagerAnalytics.js';
import type { SocialManagerPublicationBinding } from '../../../types/socialManagerPublication.js';
import type { SocialManagerPublicationDependencies } from '../../../types/socialManagerPublication.js';
import { createSocialManagerMediaPreflight } from '../adapters/createSocialManagerMediaPreflight.js';
import { loadCallerConnectionAsync } from '../adapters/loadCallerConnectionAsync.js';
import { createSocialManagerPublicationRuntime } from '../application/createSocialManagerPublicationRuntime.js';

import type { TrustedSocialManagerFileSystemPersistence } from './createTrustedSocialManagerFileSystemPersistenceAsync.js';
import {
  createTrustedSocialManagerHost,
  type CreateTrustedSocialManagerHostInput,
  type TrustedSocialManagerHost,
} from './createTrustedSocialManagerHost.js';

type Connection = NonNullable<CreateTrustedSocialManagerHostInput['connection']>;

export type CreateTrustedSocialManagerProductionHostInput = Readonly<{
  appId: string;
  authorizeCallerAsync: CreateTrustedSocialManagerHostInput['authorizeCallerAsync'];
  definition: InternalRestApiDefinition;
  persistence: Pick<TrustedSocialManagerFileSystemPersistence, 'connection' | 'drafts' | 'media'>;
  publication: Pick<SocialManagerPublicationDependencies, 'flow'>;
  scope: SocialManagerScope;
  targetDiscovery: ConnectionTargetDiscoveryPort;
  connection?: Pick<Connection, 'authorization' | 'healthAsync' | 'now' | 'revocation'>;
  authenticateCallerAsync: (request: ApiRequest) => Promise<SocialManagerCaller | undefined>;
  /** Resolve only provider-verified account facts and current grants for this exact authorization. */
  resolveProviderAsync: (
    connection: ManagedConnection,
    destination: AuthorizedTargetDescriptor,
  ) => Promise<
    | Readonly<{
        analytics: SocialAnalyticsAdapter;
        provider: SocialProviderPort;
        target: SocialTargetRef;
      }>
    | undefined
  >;
  /** Decide verified actor access to one immutable publication run. */
  decidePublicationAuthorizationAsync?: (
    request: AuthorizationDecisionRequest,
  ) => Promise<AuthorizationDecision>;
}>;

/***
 * Wire the trusted production host to Connection's delegated authorization, current target
 * discovery, Social provider ports, and one durable Flow runtime shared with its worker.
 * The embedding server owns OAuth protocol verification, credentials, grants, and transports.
 */
export function createTrustedSocialManagerProductionHost(
  input: CreateTrustedSocialManagerProductionHostInput,
): TrustedSocialManagerHost {
  const { connection, drafts, media } = input.persistence;
  const resolveAnalyticsBindingAsync = createBindingResolver(input);
  const resolveBindingAsync = createPublicationBindingResolver(resolveAnalyticsBindingAsync);
  const resolveMediaAsync = createMediaResolver(input);
  const runtime = createSocialManagerPublicationRuntime({
    ...input.publication,
    scope: input.scope,
    drafts,
    discovery: input.targetDiscovery,
    resolveBindingAsync,
    resolveMediaAsync,
    mediaPreflight: createSocialManagerMediaPreflight(
      media,
      createCapabilityResolver(input, resolveAnalyticsBindingAsync),
    ),
  });
  const host = createTrustedSocialManagerHost({
    appId: input.appId,
    definition: input.definition,
    scope: input.scope,
    drafts,
    authenticateCallerAsync: input.authenticateCallerAsync,
    authorizeCallerAsync: input.authorizeCallerAsync,
    connection: createProductionConnectionDependencies(input, connection),
    media: {
      store: media,
      isReferencedAsync: (caller, mediaId) => drafts.isMediaReferencedAsync(caller, mediaId),
    },
    capabilities: {
      drafts,
      now: input.connection?.now ?? (() => new Date().toISOString()),
      resolveBindingAsync,
      resolveAnalyticsBindingAsync,
      resolveAccountAnalyticsBindingAsync: resolveAnalyticsBindingAsync,
      resolveMediaAsync,
    },
    publication: publicationHostDependencies(runtime, input.decidePublicationAuthorizationAsync),
  });
  return { ...host, startWorkerAsync: () => startFlowWorkerAsync({ runtime: runtime.runtime }) };
}

/*** Bind durable Connection state even when provider authorization is unavailable. */
function createProductionConnectionDependencies(
  input: CreateTrustedSocialManagerProductionHostInput,
  store: TrustedSocialManagerFileSystemPersistence['connection'],
): NonNullable<CreateTrustedSocialManagerHostInput['connection']> {
  const unavailableAsync = (): Promise<never> =>
    Promise.reject(new Error('Social provider authorization is unavailable.'));
  const provider = input.connection;
  return {
    providerAvailable: provider !== undefined,
    authorization: provider
      ? supportedAuthorization(provider.authorization)
      : {
          startAsync: unavailableAsync,
          completeAsync: unavailableAsync,
          cancelAsync: unavailableAsync,
          refreshAsync: unavailableAsync,
        },
    now: provider?.now ?? (() => new Date().toISOString()),
    healthAsync: provider?.healthAsync ?? unavailableAsync,
    revocation: provider?.revocation ?? {
      provider: { findVerifiedEvidenceAsync: unavailableAsync, revokeAsync: unavailableAsync },
      credentials: { removeExactCredentialAsync: unavailableAsync },
    },
    store: { ...store, targetDiscovery: input.targetDiscovery },
    authorizationProvenance: 'provider',
  };
}

/*** Supply the optional trusted publication decision without passing an undefined port. */
function publicationHostDependencies(
  runtime: ReturnType<typeof createSocialManagerPublicationRuntime>,
  decideAuthorizationAsync: CreateTrustedSocialManagerProductionHostInput['decidePublicationAuthorizationAsync'],
) {
  return {
    runtime,
    ...(decideAuthorizationAsync === undefined ? {} : { decideAuthorizationAsync }),
  };
}

/*** Refuse unsupported live authorization providers before starting or completing OAuth. */
function supportedAuthorization(adapter: Connection['authorization']): Connection['authorization'] {
  return {
    ...adapter,
    startAsync: (attempt) => {
      if (!isSupportedProvider(attempt.provider)) throw new Error('Unsupported social provider.');
      return adapter.startAsync(attempt);
    },
    completeAsync: (attempt, callback) => {
      if (!isSupportedProvider(attempt.provider)) throw new Error('Unsupported social provider.');
      return adapter.completeAsync(attempt, callback);
    },
  };
}

/*** Keep publication bound to the exact verified provider selected for analytics. */
function createPublicationBindingResolver(resolveAsync: ReturnType<typeof createBindingResolver>) {
  return async (
    caller: SocialManagerCaller,
    destination: SocialManagerDestination,
  ): Promise<SocialManagerPublicationBinding | undefined> => {
    const binding = await resolveAsync(caller, destination);
    return (
      binding && {
        connection: binding.connection,
        provider: binding.provider,
        target: binding.target,
      }
    );
  };
}

/*** Resolve immutable caller-owned media in stored order. */
function createMediaResolver(input: CreateTrustedSocialManagerProductionHostInput) {
  return async (
    caller: SocialManagerCaller,
    mediaIds: readonly string[],
  ): Promise<readonly SocialMediaRef[]> => {
    const stored = await Promise.all(
      mediaIds.map((mediaId) => input.persistence.media.loadAsync(caller, mediaId)),
    );
    return stored.flatMap((item) => (item ? [item.media] : []));
  };
}

/*** Resolve the current provider against one caller-owned, provider-confirmed target. */
function createBindingResolver(input: CreateTrustedSocialManagerProductionHostInput) {
  const { connection } = input.persistence;
  return async (
    caller: SocialManagerCaller,
    destination: Pick<SocialManagerDestination, 'connectionId' | 'targetId'>,
  ): Promise<SocialManagerAnalyticsBinding | undefined> => {
    const owned = await loadCallerConnectionAsync(connection, caller, destination.connectionId);
    if (owned?.status !== 'connected' || !isSupportedProvider(owned.provider)) return undefined;
    const recorded = owned.targets.find((target) => target.targetId === destination.targetId);
    if (!recorded) return undefined;
    const current = await input.targetDiscovery.resolveAuthorizedTargetAsync(recorded);
    if (!current || !sameTarget(recorded, current) || current.connectionStatus !== 'connected')
      return undefined;
    const resolved = await input.resolveProviderAsync(owned, current);
    if (
      !resolved ||
      !matchesProvider(owned.provider, resolved.target.provider) ||
      resolved.provider.provider !== resolved.target.provider ||
      resolved.target.accountId !== owned.accountId ||
      resolved.target.destinationId !== current.targetId
    )
      return undefined;
    return { connection: owned, ...resolved };
  };
}

/*** Resolve media capability through the same current authorization used by publication. */
function createCapabilityResolver(
  input: CreateTrustedSocialManagerProductionHostInput,
  resolveBindingAsync: ReturnType<typeof createBindingResolver>,
) {
  const { connection } = input.persistence;
  return async (
    command: Parameters<Parameters<typeof createSocialManagerMediaPreflight>[1]>[0],
  ) => {
    const caller = {
      tenantId: command.tenantId,
      projectId: input.scope.projectId,
      environmentId: input.scope.environmentId,
      actorId: command.actorId,
    };
    const matches = (await connection.listConnectionsAsync(caller)).filter(
      (owned) =>
        owned.accountId === command.target.accountId &&
        owned.targets.some((target) => target.targetId === command.target.destinationId) &&
        matchesProvider(owned.provider, command.target.provider),
    );
    if (matches.length !== 1) return null;
    const [owned] = matches;
    if (!owned) return null;
    const binding = await resolveBindingAsync(caller, {
      connectionId: owned.connectionId,
      targetId: command.target.destinationId,
    });
    if (!binding || !sameSocialTarget(binding.target, command.target)) return null;
    return binding.provider.getCapabilityAsync(command.target);
  };
}

/*** Require the preflight target to equal the verified provider binding. */
function sameSocialTarget(a: SocialTargetRef, b: SocialTargetRef): boolean {
  return (
    a.provider === b.provider &&
    a.accountId === b.accountId &&
    a.destinationId === b.destinationId &&
    a.accountType === b.accountType &&
    a.destinationType === b.destinationType
  );
}

/*** Admit only the live providers configured for this MVP. */
function isSupportedProvider(provider: string): boolean {
  return provider === 'instagram-login' || provider === 'facebook-login' || provider === 'linkedin';
}

/*** Bind a Social adapter to the same provider as the durable Connection record. */
function matchesProvider(connectionProvider: string, socialProvider: string): boolean {
  return connectionProvider === 'linkedin'
    ? socialProvider === 'linkedin'
    : socialProvider === 'instagram';
}

/*** Reject discovery responses that drift from the caller-owned recorded target. */
function sameTarget(a: AuthorizedTargetDescriptor, b: AuthorizedTargetDescriptor): boolean {
  return (
    a.tenantId === b.tenantId &&
    a.projectId === b.projectId &&
    a.environmentId === b.environmentId &&
    a.actorId === b.actorId &&
    a.connectionId === b.connectionId &&
    a.accountId === b.accountId &&
    a.provider === b.provider &&
    a.targetId === b.targetId
  );
}
