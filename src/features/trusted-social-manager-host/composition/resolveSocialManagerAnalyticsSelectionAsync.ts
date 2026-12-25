import type { SocialManagerCaller } from '../../../types/socialManager.js';
import type {
  SocialManagerAnalyticsSelection,
  SocialManagerPublicationAnalyticsSelection,
} from '../../../types/socialManagerAnalytics.js';
import type { createSocialManagerPublicationRuntime } from '../application/createSocialManagerPublicationRuntime.js';
import { isSocialManagerPublishedContentAsync } from '../application/isSocialManagerPublishedContentAsync.js';

import type { SocialManagerCapabilityHostDependencies } from './createSocialManagerCapabilityOperations.js';
import { resolveSocialManagerAnalyticsBindingAsync } from './resolveSocialManagerAnalyticsBindingAsync.js';
import { resolveSocialManagerDraftDestinationAsync } from './resolveSocialManagerDraftDestinationAsync.js';

type PublicationRuntime = ReturnType<typeof createSocialManagerPublicationRuntime>;

/***
 * Resolve the owned binding of one account or publication analytics selection. Account selections use
 * the host's optional account analytics port.
 */
export async function resolveSocialManagerAnalyticsSelectionAsync(
  input: SocialManagerCapabilityHostDependencies,
  publications: PublicationRuntime | undefined,
  caller: SocialManagerCaller,
  selection: SocialManagerAnalyticsSelection,
) {
  if (selection.draftId !== undefined)
    return resolvePublicationAsync(input, publications, caller, selection);
  const resolveAsync = input.resolveAccountAnalyticsBindingAsync;
  return resolveAsync && resolveSocialManagerAnalyticsBindingAsync(resolveAsync, caller, selection);
}

/*** Resolve a publication selection and require a receipt for any selected published content. */
async function resolvePublicationAsync(
  input: SocialManagerCapabilityHostDependencies,
  publications: PublicationRuntime | undefined,
  caller: SocialManagerCaller,
  selection: SocialManagerPublicationAnalyticsSelection,
) {
  const resolved = await resolveSocialManagerDraftDestinationAsync(input.drafts, caller, selection);
  if (!resolved) return undefined;
  const binding = await resolveSocialManagerAnalyticsBindingAsync(
    input.resolveAnalyticsBindingAsync,
    caller,
    resolved.destination,
  );
  if (!binding || selection.contentId === undefined) return binding;
  const published =
    publications &&
    (await isSocialManagerPublishedContentAsync(
      publications,
      caller,
      input.drafts,
      selection,
      binding.target,
    ));
  return published ? binding : undefined;
}
