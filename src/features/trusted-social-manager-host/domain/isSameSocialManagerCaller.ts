import type { SocialManagerCaller } from '../../../types/socialManager.js';

/*** Compare every server-owned scope and actor field of two Social Manager callers. */
export function isSameSocialManagerCaller(
  left: SocialManagerCaller,
  right: SocialManagerCaller,
): boolean {
  return (
    left.tenantId === right.tenantId &&
    left.projectId === right.projectId &&
    left.environmentId === right.environmentId &&
    left.actorId === right.actorId
  );
}
