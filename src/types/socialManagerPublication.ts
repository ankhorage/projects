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
  readonly target: SocialTargetRef;
  readonly provider: SocialProviderPort;
}

export interface SocialManagerPublicationDependencies {
  readonly scope: SocialManagerScope;
  readonly drafts: SocialManagerDraftStore;
  readonly flow: Omit<FlowRuntimeDependencies, 'nodeRegistry' | 'security'> & {
    readonly security: FlowSecurityPort;
  };
  readonly discovery: ConnectionTargetDiscoveryPort;
  readonly resolveBindingAsync: (
    caller: SocialManagerCaller,
    destination: SocialManagerDestination,
  ) => Promise<SocialManagerPublicationBinding | undefined>;
  readonly resolveMediaAsync: (
    caller: SocialManagerCaller,
    mediaIds: readonly string[],
  ) => Promise<readonly SocialMediaRef[]>;
  readonly mediaPreflight: SocialMediaPreflightPort;
}

export interface SocialManagerPublicationRequest {
  readonly caller: SocialManagerCaller;
  readonly draftId: string;
  readonly revision: number;
  readonly destinationIndex: number;
  readonly runAt?: string;
}
