import type { ApiHandler, ApiRequest } from '@ankhorage/api';

import type { SocialManagerDraftStore, SocialManagerScope } from '../../../types/socialManager.js';
import { hasActiveSocialManagerPublicationAsync } from '../application/hasActiveSocialManagerPublicationAsync.js';

import type { SocialManagerPublicationHostDependencies } from './createSocialManagerPublicationOperations.js';

type DraftDeletionOperation = Readonly<{
  handler: ApiHandler;
  intent: 'delete';
  method: 'DELETE';
}>;

/*** Bind deletion of an eligible draft behind the trusted host's caller authorization. */
export function createSocialManagerDraftDeletionOperation(
  drafts: SocialManagerDraftStore,
  scope: SocialManagerScope,
  publication: SocialManagerPublicationHostDependencies | undefined,
): Readonly<Record<string, DraftDeletionOperation>> {
  return {
    'projects.social.drafts.delete': {
      intent: 'delete',
      method: 'DELETE',
      handler: async (request) => deleteDraftAsync(drafts, scope, publication, request),
    },
  };
}

/*** Remove an editable draft only when no publication in this environment is active for it. */
async function deleteDraftAsync(
  drafts: SocialManagerDraftStore,
  scope: SocialManagerScope,
  publication: SocialManagerPublicationHostDependencies | undefined,
  request: ApiRequest,
) {
  const id = request.params.draftId;
  if (!id) return invalidResponse();
  if (!publication) return tombstoneDraftAsync(drafts, scope, id);
  const { runtime } = publication;
  const result = await runtime.runDraftDeletionAsync(scope, id, async () =>
    (await hasActiveSocialManagerPublicationAsync(runtime, scope, id))
      ? conflictResponse('draft_has_active_publication')
      : tombstoneDraftAsync(drafts, scope, id),
  );
  if (result.ok) return result.value;
  // A schedule in flight is about to create an active publication; otherwise a deletion is running.
  return conflictResponse(
    result.reason === 'keyed_busy' ? 'draft_has_active_publication' : 'draft_busy',
  );
}

/*** Refuse without identifying the publication, or its owner, that holds the draft. */
function conflictResponse(code: 'draft_busy' | 'draft_has_active_publication') {
  return { status: 409, body: { error: { code } } };
}

/*** Tombstone the editable projection and report an absent draft without further detail. */
async function tombstoneDraftAsync(
  drafts: SocialManagerDraftStore,
  scope: SocialManagerScope,
  id: string,
) {
  return (await drafts.deleteAsync(scope, id)) === 'deleted' ? { status: 204 } : missingResponse();
}

/*** Return a stable validation error without echoing untrusted input. */
function invalidResponse() {
  return { status: 400, body: { error: { code: 'invalid_draft' } } };
}

/*** Do not distinguish an absent draft from one outside the authorized scope. */
function missingResponse() {
  return { status: 404, body: { error: { code: 'draft_not_found' } } };
}
