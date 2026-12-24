import type {
  SocialManagerCaller,
  SocialManagerContentRow,
  SocialManagerDraft,
  SocialManagerDraftStore,
  SocialManagerScope,
} from '../../../types/socialManager.js';

import type { createSocialManagerPublicationRuntime } from './createSocialManagerPublicationRuntime.js';
import {
  listSocialManagerContentPublicationsAsync,
  type SocialManagerContentPublication,
} from './listSocialManagerContentPublicationsAsync.js';

type PublicationRuntime = ReturnType<typeof createSocialManagerPublicationRuntime>;

/*** List uncovered current drafts and caller-owned publication runs as authoritative Content Hub rows. */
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
  const uncoveredIds = new Set(
    currentDrafts
      .filter((draft) => !isCoveredByPublications(draft, publications))
      .map((draft) => draft.id),
  );
  return [
    ...draftRows.filter((draftRow) => uncoveredIds.has(draftRow.draftId)),
    ...publications.map((publicationRow) => ({
      id: `publication:${publicationRow.runId}`,
      kind: 'publication' as const,
      ...publicationRow,
    })),
  ];
}

/*** Require an in-flight or succeeded run for every destination of the exact current draft revision. */
function isCoveredByPublications(
  draft: SocialManagerDraft,
  publications: readonly SocialManagerContentPublication[],
): boolean {
  const coveringStatuses = ['pending', 'running', 'waiting_for_approval', 'succeeded'];
  const { destinations } = draft.content;
  return (
    destinations.length > 0 &&
    destinations.every((_destination, destinationIndex) =>
      publications.some(
        (publication) =>
          publication.draftId === draft.id &&
          publication.revision === draft.revision &&
          publication.destinationIndex === destinationIndex &&
          coveringStatuses.includes(publication.status),
      ),
    )
  );
}
