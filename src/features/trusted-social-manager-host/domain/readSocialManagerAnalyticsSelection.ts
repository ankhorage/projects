import { isRecord } from '@ankhorage/utility/object';

import type { SocialManagerAnalyticsSelection } from '../../../types/socialManagerAnalytics.js';

import { readSocialManagerDraftSelection } from './readSocialManagerDraftSelection.js';

/*** Read exactly one account or immutable publication analytics selection from a query or JSON body. */
export function readSocialManagerAnalyticsSelection(
  value: unknown,
): SocialManagerAnalyticsSelection | undefined {
  if (!isRecord(value)) return undefined;
  const { connectionId, targetId, draftId, revision, destinationIndex, contentId } = value;
  if (connectionId === undefined && targetId === undefined) {
    const publication = readSocialManagerDraftSelection(value);
    if (!publication || (contentId !== undefined && !isNonEmptyString(contentId))) return undefined;
    return { ...publication, ...(contentId === undefined ? {} : { contentId }) };
  }
  const mixed = [draftId, revision, destinationIndex, contentId].some((item) => item !== undefined);
  return !mixed && isNonEmptyString(connectionId) && isNonEmptyString(targetId)
    ? { connectionId, targetId }
    : undefined;
}

/*** Narrow one untrusted identifier. */
function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}
