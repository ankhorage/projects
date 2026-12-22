import type { ApiHandler } from '@ankhorage/api';

import type {
  SocialManagerCaller,
  SocialManagerDraftStore,
  SocialManagerScope,
} from '../../../types/socialManager.js';
import type { createSocialManagerPublicationRuntime } from '../application/createSocialManagerPublicationRuntime.js';
import { listSocialManagerContentRowsAsync } from '../application/listSocialManagerContentRowsAsync.js';

type PublicationRuntime = ReturnType<typeof createSocialManagerPublicationRuntime>;
type ContentOperation = Readonly<{
  handler: ApiHandler;
  intent: 'read';
  method: 'GET';
}>;

/*** Bind the flat authoritative Content Hub projection to the authenticated caller. */
export function createSocialManagerContentOperations(
  drafts: SocialManagerDraftStore,
  scope: SocialManagerScope,
  runtime: PublicationRuntime | undefined,
  callerOf: (request: Parameters<ApiHandler>[0]) => SocialManagerCaller | undefined,
): Readonly<Record<string, ContentOperation>> {
  return {
    'projects.social.content.list': {
      intent: 'read',
      method: 'GET',
      handler: async (request) => ({
        body: await listSocialManagerContentRowsAsync(drafts, scope, runtime, callerOf(request)),
      }),
    },
  };
}
