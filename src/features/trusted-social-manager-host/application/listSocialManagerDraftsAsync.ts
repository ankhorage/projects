import type {
  SocialManagerCaller,
  SocialManagerDraftStore,
  SocialManagerScope,
} from '../../../types/socialManager.js';

import type { createSocialManagerPublicationRuntime } from './createSocialManagerPublicationRuntime.js';
import { listSocialManagerContentPublicationsAsync } from './listSocialManagerContentPublicationsAsync.js';

type PublicationRuntime = ReturnType<typeof createSocialManagerPublicationRuntime>;

/*** Attach caller-owned immutable publication records to the active editable draft projection. */
export async function listSocialManagerDraftsAsync(
  drafts: SocialManagerDraftStore,
  scope: SocialManagerScope,
  runtime: PublicationRuntime | undefined,
  caller: SocialManagerCaller | undefined,
) {
  const current = await drafts.listAsync(scope);
  if (!runtime || !caller) return current;
  const publications = await listSocialManagerContentPublicationsAsync(runtime, caller, drafts);
  return current.map((draft) => ({
    ...draft,
    publications: publications.filter((item) => item.draftId === draft.id),
  }));
}
