import type { SocialTargetRef } from '@ankhorage/social';

import type { SocialManagerCaller, SocialManagerDraftStore } from '../../../types/socialManager.js';
import type { SocialManagerPublicationAnalyticsSelection } from '../../../types/socialManagerAnalytics.js';

import type { createSocialManagerPublicationRuntime } from './createSocialManagerPublicationRuntime.js';
import { listSocialManagerContentPublicationsAsync } from './listSocialManagerContentPublicationsAsync.js';

/***
 * Whether an authoritative receipt of a caller-owned publication of exactly this draft revision and
 * destination names the content at the resolved provider destination.
 */
export async function isSocialManagerPublishedContentAsync(
  runtime: ReturnType<typeof createSocialManagerPublicationRuntime>,
  caller: SocialManagerCaller,
  drafts: SocialManagerDraftStore,
  { draftId, revision, destinationIndex, contentId }: SocialManagerPublicationAnalyticsSelection,
  target: SocialTargetRef,
): Promise<boolean> {
  if (contentId === undefined) return false;
  const publications = await listSocialManagerContentPublicationsAsync(runtime, caller, drafts);
  return publications.some(
    (publication) =>
      publication.draftId === draftId &&
      publication.revision === revision &&
      publication.destinationIndex === destinationIndex &&
      publication.receipt?.resourceId === contentId &&
      publication.receipt.provider === target.provider &&
      publication.receipt.destinationId === target.destinationId,
  );
}
