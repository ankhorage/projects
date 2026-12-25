import type { SocialAnalyticsQuery, SocialTargetRef } from '@ankhorage/social';

import type { SocialManagerCaller } from '../../../types/socialManager.js';

/*** Derive analytics provenance solely from server-authenticated identity and selected provider target. */
export function createAnalyticsQuery(
  caller: SocialManagerCaller,
  target: SocialTargetRef,
  providerMetricIds: readonly string[],
  contentId: string | undefined,
): SocialAnalyticsQuery {
  return {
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
