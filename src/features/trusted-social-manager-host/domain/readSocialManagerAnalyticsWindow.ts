import type { SocialAnalyticsQuery } from '@ankhorage/social';
import { isRecord } from '@ankhorage/utility/object';

/***
 * Read the optional reporting window of one analytics retrieval body. An absent window is valid; a
 * malformed or reversed one is rejected. Only the two boundaries are passed on.
 */
export function readSocialManagerAnalyticsWindow(
  value: unknown,
): Readonly<{ window?: SocialAnalyticsQuery['window'] }> | undefined {
  if (!isRecord(value) || value.window === undefined) return {};
  if (!isRecord(value.window)) return undefined;
  const { startedAt, endedAt } = value.window;
  return typeof startedAt === 'string' &&
    typeof endedAt === 'string' &&
    Date.parse(startedAt) <= Date.parse(endedAt)
    ? { window: { startedAt, endedAt } }
    : undefined;
}
