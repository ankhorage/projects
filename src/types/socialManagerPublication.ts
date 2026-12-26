import type { ConnectionTargetDiscoveryPort, ManagedConnection } from '@ankhorage/connection';
import type { FlowRuntimeDependencies, FlowSecurityPort } from '@ankhorage/flow';
import type {
  SocialMediaPreflightPort,
  SocialMediaRef,
  SocialProviderPort,
  SocialTargetRef,
} from '@ankhorage/social';

import type {
  SocialManagerCaller,
  SocialManagerDestination,
  SocialManagerDraftStore,
  SocialManagerScope,
} from './socialManager.js';

export interface SocialManagerPublicationBinding {
  readonly connection: ManagedConnection;
  readonly provider: SocialProviderPort;
  readonly target: SocialTargetRef;
}

export interface SocialManagerPublicationDependencies {
  readonly discovery: ConnectionTargetDiscoveryPort;
  readonly drafts: SocialManagerDraftStore;
  readonly flow: Omit<FlowRuntimeDependencies, 'nodeRegistry' | 'security'> & {
    readonly security: FlowSecurityPort;
  };
  readonly mediaPreflight: SocialMediaPreflightPort;
  readonly scope: SocialManagerScope;
  readonly resolveBindingAsync: (
    caller: SocialManagerCaller,
    destination: SocialManagerDestination,
  ) => Promise<SocialManagerPublicationBinding | undefined>;
  readonly resolveMediaAsync: (
    caller: SocialManagerCaller,
    mediaIds: readonly string[],
  ) => Promise<readonly SocialMediaRef[]>;
}

/*** A civil `YYYY-MM-DD` date and `HH:mm` time observed in a named IANA time zone such as `Europe/Zurich`. */
export interface SocialManagerLocalSchedule {
  readonly localDate: string;
  readonly localTime: string;
  readonly timeZone: string;
}

/***
 * JSON request body of `projects.social.publications.schedule`. Send either a canonical UTC `runAt`
 * or all local schedule fields, never both. The host resolves local fields to `runAt` and rejects them
 * with status 400 and `invalid_local_time`, `invalid_time_zone`, `nonexistent_local_time`,
 * `ambiguous_local_time`, or `past_local_time`.
 */
export type SocialManagerPublicationScheduleBody = Readonly<{
  destinationIndex: number;
  draftId: string;
  revision: number;
}> &
  (
    | Readonly<{ runAt: string; localDate?: never; localTime?: never }>
    | (SocialManagerLocalSchedule & Readonly<{ runAt?: never }>)
  );

export interface SocialManagerPublicationRequest {
  readonly caller: SocialManagerCaller;
  readonly destinationIndex: number;
  readonly draftId: string;
  readonly revision: number;
  readonly runAt?: string;
}

/***
 * Names the publication read capabilities whose previous results are no longer authoritative. It
 * carries no publication, actor, or state data; consumers read the authorized projections again.
 */
export type SocialManagerPublicationInvalidation = Readonly<{
  capabilities: readonly string[];
}>;

/*** Trusted-host subscription of one authorized caller to its committed publication changes. */
export type SocialManagerPublicationInvalidationSource = Readonly<{
  /*** Register a listener and return the function that removes it. */
  subscribe: (listener: (invalidation: SocialManagerPublicationInvalidation) => void) => () => void;
}>;
