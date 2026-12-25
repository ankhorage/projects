import type {
  SocialManagerCaller,
  SocialManagerDestination,
} from '../../../types/socialManager.js';
import type { SocialManagerAnalyticsBinding } from '../../../types/socialManagerAnalytics.js';

import { targetForConnection } from './targetForConnection.js';

type Selection = Pick<SocialManagerDestination, 'connectionId' | 'targetId'>;

/***
 * Resolve the analytics binding of one selected destination and verify that the authenticated caller
 * owns its connected connection and that the destination is currently discovered on it.
 */
export async function resolveSocialManagerAnalyticsBindingAsync<TSelection extends Selection>(
  resolveAsync: (
    caller: SocialManagerCaller,
    destination: TSelection,
  ) => Promise<SocialManagerAnalyticsBinding | undefined>,
  caller: SocialManagerCaller,
  selection: TSelection,
): Promise<SocialManagerAnalyticsBinding | undefined> {
  const binding = await resolveAsync(caller, selection);
  if (!binding) return undefined;
  const { connectionId, targetId } = selection;
  const { connection, target, provider } = binding;
  const discovered = targetForConnection(connection, targetId);
  return discovered &&
    connection.connectionId === connectionId &&
    connection.tenantId === caller.tenantId &&
    connection.projectId === caller.projectId &&
    connection.environmentId === caller.environmentId &&
    connection.actorId === caller.actorId &&
    target.provider === discovered.provider &&
    target.accountId === discovered.accountId &&
    target.destinationId === discovered.destinationId &&
    provider.provider === discovered.provider
    ? binding
    : undefined;
}
