import type { ManagedConnection } from '@ankhorage/connection';

import type { SocialManagerCaller } from '../../../types/socialManager.js';

import { socialManagerConnectionReference } from './readSocialManagerConnectionRequest.js';

/*** Compare the authenticated caller with every durable authorization ownership dimension. */
export function isSocialManagerConnectionOwner(
  value: Pick<ManagedConnection, keyof SocialManagerCaller>,
  caller: SocialManagerCaller,
): boolean {
  return (
    value.tenantId === caller.tenantId &&
    value.projectId === caller.projectId &&
    value.environmentId === caller.environmentId &&
    value.actorId === caller.actorId
  );
}

/*** Construct one exact server-owned revocation operation for a caller-owned target. */
export function socialManagerRevocationOperation(connection: ManagedConnection, targetId: string) {
  return {
    ...socialManagerConnectionReference(connection),
    targetId,
    authorizationId: connection.authorizationId,
    effectId: `social-revocation:${connection.connectionId}:${connection.authorizationId}:${targetId}`,
  };
}
