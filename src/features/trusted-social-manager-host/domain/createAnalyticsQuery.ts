import type { SocialAnalyticsQuery, SocialTargetRef } from '@ankhorage/social';

import type { SocialManagerCaller } from '../../../types/socialManager.js';

/***
 * Derive analytics provenance solely from server-authenticated identity and selected provider target.
 * The grant reference comes only from the server-resolved connection, never from the request.
 */
export function createAnalyticsQuery(
  caller: SocialManagerCaller,
  binding: Readonly<{ authorizationRef: string; target: SocialTargetRef }>,
  providerMetricIds: readonly string[],
  contentId: string | undefined,
  window: SocialAnalyticsQuery['window'],
): SocialAnalyticsQuery {
  const { authorizationRef, target } = binding;
  return {
    authorizationRef,
    ...(window === undefined ? {} : { window }),
    provenance: {
      tenantId: caller.tenantId,
      provider: target.provider as SocialAnalyticsQuery['provenance']['provider'],
      accountId: target.accountId,
      targetId: target.destinationId,
      ...(contentId === undefined ? {} : { contentId }),
    },
    providerMetricIds,
  };
}
