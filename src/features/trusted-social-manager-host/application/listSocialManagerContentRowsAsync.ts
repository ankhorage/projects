import type {
  SocialManagerCaller,
  SocialManagerContentRow,
  SocialManagerDraftStore,
  SocialManagerScope,
} from '../../../types/socialManager.js';

import type { createSocialManagerPublicationRuntime } from './createSocialManagerPublicationRuntime.js';
import { listSocialManagerContentPublicationsAsync } from './listSocialManagerContentPublicationsAsync.js';

type PublicationRuntime = ReturnType<typeof createSocialManagerPublicationRuntime>;

/*** List current drafts and caller-owned publication runs as distinct authoritative Content Hub rows. */
export async function listSocialManagerContentRowsAsync(
  drafts: SocialManagerDraftStore,
  scope: SocialManagerScope,
  runtime: PublicationRuntime | undefined,
  caller: SocialManagerCaller | undefined,
): Promise<readonly SocialManagerContentRow[]> {
  const currentDrafts = await drafts.listAsync(scope);
  const draftRows = currentDrafts.map((draft) => ({
    id: `draft:${draft.id}`,
    kind: 'draft' as const,
    draftId: draft.id,
    revision: draft.revision,
    title: draft.content.title,
    mediaIds: draft.content.mediaIds,
    createdAt: draft.createdAt,
    updatedAt: draft.updatedAt,
  }));
  if (!runtime || !caller) return draftRows;
  const publications = await listSocialManagerContentPublicationsAsync(runtime, caller, drafts);
  return [
    ...draftRows,
    ...publications.map((publicationRow) => ({
      id: `publication:${publicationRow.runId}`,
      kind: 'publication' as const,
      ...publicationRow,
    })),
  ];
}
