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

/*** List uncovered current drafts and current caller-owned publication runs as authoritative Content Hub rows. */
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
  const currentPublications = await selectCurrentPublicationsAsync(
    runtime,
    caller,
    publications,
    uncoveredIds,
  );
  return [
    ...draftRows.filter((draftRow) => uncoveredIds.has(draftRow.draftId)),
    ...currentPublications.map((publicationRow) => ({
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

/***
 * Leave historical attempts to publication history: cancelled runs, failed or timed-out runs of a
 * post whose editable draft is listed, and those followed by a newer attempt for the same draft
 * revision and destination. Live and succeeded runs stay.
 */
async function selectCurrentPublicationsAsync(
  runtime: PublicationRuntime,
  caller: SocialManagerCaller,
  publications: readonly SocialManagerContentPublication[],
  listedDraftIds: ReadonlySet<string>,
): Promise<readonly SocialManagerContentPublication[]> {
  const runs = await runtime.runtime.listRunsAsync({
    tenantId: caller.tenantId,
    projectId: caller.projectId,
  });
  // Creation order, not the planned instant; the run id only breaks exact ties deterministically.
  const orderById = new Map(runs.map((run) => [run.id, `${run.createdAt} ${run.id}`]));
  const orderOf = (publication: SocialManagerContentPublication) =>
    orderById.get(publication.runId) ?? '';
  return publications.filter((publication) => {
    if (publication.status === 'cancelled') return false;
    if (publication.status !== 'failed' && publication.status !== 'timed_out') return true;
    if (listedDraftIds.has(publication.draftId)) return false;
    return !publications.some(
      (other) =>
        other.draftId === publication.draftId &&
        other.revision === publication.revision &&
        other.destinationIndex === publication.destinationIndex &&
        orderOf(other) > orderOf(publication),
    );
  });
}
