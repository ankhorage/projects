import type {
  SocialAnalyticsAdapter,
  SocialAnalyticsCapability,
  SocialAnalyticsObservation,
  SocialAnalyticsQuery,
} from '@ankhorage/social';

import type { SocialManagerDestination } from './socialManager.js';
import type { SocialManagerPublicationBinding } from './socialManagerPublication.js';

/***
 * A connection and one of its discovered destinations, for account analytics without a draft. The
 * host accepts it only when the authenticated caller owns the connection and the destination is
 * currently discovered on it.
 */
export type SocialManagerAccountAnalyticsSelection = Readonly<
  Pick<SocialManagerDestination, 'connectionId' | 'targetId'> & {
    contentId?: never;
    destinationIndex?: never;
    draftId?: never;
    revision?: never;
  }
>;

/***
 * An immutable publication destination. `contentId` selects post analytics and must equal the
 * `resourceId` of a receipt of the caller's own publication of this revision and destination.
 */
export type SocialManagerPublicationAnalyticsSelection = Readonly<{
  destinationIndex: number;
  draftId: string;
  revision: number;
  connectionId?: never;
  contentId?: string;
  targetId?: never;
}>;

/*** Exactly one of the two analytics sources; mixed selections are rejected. */
export type SocialManagerAnalyticsSelection =
  SocialManagerAccountAnalyticsSelection | SocialManagerPublicationAnalyticsSelection;

/***
 * Query of `projects.social.analytics.capabilities`. `providerMetricIds` holds provider-native metric
 * names, repeated or comma-separated.
 */
export type SocialManagerAnalyticsCapabilitiesRequest = SocialManagerAnalyticsSelection &
  Readonly<{ providerMetricIds: readonly string[] | string }>;

/***
 * JSON body of `projects.social.analytics.retrieve`; `maximumAgeMs` is the caller's freshness policy.
 * `window` is the requested reporting period, for providers that measure over a selected one. The
 * provider authorization is resolved by the host and cannot be supplied.
 */
export type SocialManagerAnalyticsRetrieveRequest = SocialManagerAnalyticsSelection &
  Readonly<{
    maximumAgeMs: number;
    providerMetricIds: readonly string[];
    window?: SocialAnalyticsQuery['window'];
  }>;

/*** Canonical Social support or unavailability for every requested metric, with unit and provenance. */
export type SocialManagerAnalyticsCapabilitiesResponse = readonly SocialAnalyticsCapability[];

/*** Canonical Social observations with availability, provenance, unit, window and freshness. */
export type SocialManagerAnalyticsRetrieveResponse = readonly SocialAnalyticsObservation[];

/***
 * Redacted failure body. Status 400 reports `invalid_social_capability_request`, 404
 * `social_destination_not_found`, and 502 `social_analytics_unavailable` when the provider adapter
 * fails or returns data that Social rejects.
 */
export type SocialManagerAnalyticsError = Readonly<{
  error: Readonly<{
    code:
      | 'invalid_social_capability_request'
      | 'social_analytics_unavailable'
      | 'social_destination_not_found';
  }>;
}>;

/*** The server-resolved publication binding together with its provider analytics reader. */
export type SocialManagerAnalyticsBinding = SocialManagerPublicationBinding &
  Readonly<{ analytics: SocialAnalyticsAdapter }>;
