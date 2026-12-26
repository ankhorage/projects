import type { ApiHandler, ApiRequest } from '@ankhorage/api';

import type {
  SocialManagerCaller,
  SocialManagerDraftStore,
  SocialManagerScope,
} from '../../../types/socialManager.js';
import { listSocialManagerContentPublicationsAsync } from '../application/listSocialManagerContentPublicationsAsync.js';

import type { SocialManagerPublicationHostDependencies } from './createSocialManagerPublicationOperations.js';

type DraftDeletionOperation = Readonly<{
  handler: ApiHandler;
  intent: 'delete';
  method: 'DELETE';
}>;

/*** Bind deletion of an eligible draft to the authenticated trusted-host caller. */
export function createSocialManagerDraftDeletionOperation(
  drafts: SocialManagerDraftStore,
  scope: SocialManagerScope,
  publication: SocialManagerPublicationHostDependencies | undefined,
  callerOf: (request: ApiRequest) => SocialManagerCaller | undefined,
): Readonly<Record<string, DraftDeletionOperation>> {
  return {
    'projects.social.drafts.delete': {
      intent: 'delete',
      method: 'DELETE',
      handler: async (request) =>
        deleteDraftAsync(drafts, scope, publication, callerOf(request), request),
    },
  };
}

/*** Remove an editable draft only when no caller-owned publication is active for it. */
async function deleteDraftAsync(
  drafts: SocialManagerDraftStore,
  scope: SocialManagerScope,
  publication: SocialManagerPublicationHostDependencies | undefined,
  caller: SocialManagerCaller | undefined,
  request: ApiRequest,
) {
  const id = request.params.draftId;
  if (!id) return invalidResponse();
  const publications =
    publication && caller
      ? await listSocialManagerContentPublicationsAsync(publication.runtime, caller, drafts)
      : [];
  if (publications.some((item) => item.draftId === id && isActivePublication(item.status))) {
    return { status: 409, body: { error: { code: 'draft_has_active_publication' } } };
  }
  return (await drafts.deleteAsync(scope, id)) === 'deleted' ? { status: 204 } : missingResponse();
}

/*** Active Flow runs retain an execution obligation and must be cancelled explicitly. */
function isActivePublication(status: string): boolean {
  return ['pending', 'running', 'waiting_for_approval'].includes(status);
}

/*** Return a stable validation error without echoing untrusted input. */
function invalidResponse() {
  return { status: 400, body: { error: { code: 'invalid_draft' } } };
}

/*** Do not distinguish an absent draft from one outside the authorized scope. */
function missingResponse() {
  return { status: 404, body: { error: { code: 'draft_not_found' } } };
}
