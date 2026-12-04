import { createHash } from 'node:crypto';

import type { SocialManagerPublicationRequest } from '../../../types/socialManagerPublication.js';

/*** Derive the stable Flow identity for one immutable Social publication intent. */
export function socialManagerPublicationIdentity(request: SocialManagerPublicationRequest): string {
  const { caller, draftId, revision, destinationIndex, runAt } = request;
  return (
    'social-' +
    createHash('sha256')
      .update(
        JSON.stringify([
          caller.tenantId,
          caller.projectId,
          caller.environmentId,
          caller.actorId,
          draftId,
          revision,
          destinationIndex,
          runAt ?? null,
        ]),
      )
      .digest('hex')
  );
}
