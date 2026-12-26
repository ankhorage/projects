import type { ApiRequest } from '@ankhorage/api';

import type { SocialManagerCaller, SocialManagerScope } from '../../../types/socialManager.js';

import type { CreateTrustedSocialManagerHostInput } from './createTrustedSocialManagerHost.js';

/*** Accept only an authenticated actor of the exact server-owned tenant, project, and environment. */
export async function authenticateScopedSocialManagerCallerAsync(
  input: Pick<CreateTrustedSocialManagerHostInput, 'authenticateCallerAsync'>,
  scope: SocialManagerScope,
  request: ApiRequest,
): Promise<SocialManagerCaller | undefined> {
  const caller = await input.authenticateCallerAsync(request);
  return caller !== undefined &&
    typeof caller.actorId === 'string' &&
    caller.actorId.trim().length > 0 &&
    caller.tenantId === scope.tenantId &&
    caller.projectId === scope.projectId &&
    caller.environmentId === scope.environmentId
    ? caller
    : undefined;
}
