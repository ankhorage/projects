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

export interface SocialManagerPublicationRequest {
  readonly caller: SocialManagerCaller;
  readonly destinationIndex: number;
  readonly draftId: string;
  readonly revision: number;
  readonly runAt?: string;
}
