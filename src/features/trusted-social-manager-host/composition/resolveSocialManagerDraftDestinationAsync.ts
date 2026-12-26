import type { SocialManagerCaller, SocialManagerDraftStore } from '../../../types/socialManager.js';

/*** Read the immutable destination rather than trusting a browser-supplied connection or target identity. */
export async function resolveSocialManagerDraftDestinationAsync(
  drafts: SocialManagerDraftStore,
  caller: SocialManagerCaller,
  selection: Readonly<{ destinationIndex: number; draftId: string; revision: number }>,
) {
  const draft = await drafts.readAsync(caller, selection.draftId, selection.revision);
  const destination = draft?.content.destinations[selection.destinationIndex];
  return destination === undefined ? undefined : { destination };
}
