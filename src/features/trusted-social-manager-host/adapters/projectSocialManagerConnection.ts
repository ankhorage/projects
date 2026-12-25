import type {
  AuthorizationHealthSnapshot,
  ConnectionSnapshot,
  ManagedConnection,
} from '@ankhorage/connection';

import type { SocialManagerAuthorizationProvenance } from '../../../types/socialManager.js';

/*** Project caller-owned connections, with host-declared provenance, without authorization data. */
export function projectSocialManagerConnection(
  authorizationProvenance: SocialManagerAuthorizationProvenance,
) {
  return (connection: ManagedConnection) => ({
    authorizationProvenance,
    connectionId: connection.connectionId,
    provider: connection.provider,
    accountId: connection.accountId,
    status: connection.status,
    scopes: connection.grantedScopes,
    revision: connection.revision,
  });
}

/*** Redact a use-case result that carries a durable connection; pass other states through. */
export function socialManagerConnectionResultSuccess<State extends object>(
  result: ConnectionSnapshot | State,
  authorizationProvenance: SocialManagerAuthorizationProvenance,
) {
  return socialManagerConnectionSuccess(
    200,
    'connection' in result
      ? { connection: projectSocialManagerConnection(authorizationProvenance)(result.connection) }
      : result,
  );
}

/*** Ensure a trusted health adapter cannot substitute a different durable authorization binding. */
export function isSocialManagerConnectionHealth(
  connection: ManagedConnection,
  health: AuthorizationHealthSnapshot,
): boolean {
  return (
    health.tenantId === connection.tenantId &&
    health.projectId === connection.projectId &&
    health.environmentId === connection.environmentId &&
    health.actorId === connection.actorId &&
    health.provider === connection.provider &&
    health.connectionId === connection.connectionId &&
    health.accountId === connection.accountId &&
    health.authorizationId === connection.authorizationId
  );
}

/*** Project one successful connection use-case result through the host response envelope. */
export function socialManagerConnectionSuccess(status: number, body: unknown) {
  return { status, body };
}

/*** Return a stable validation error without reflecting untrusted connection input. */
export function socialManagerConnectionInvalid() {
  return { status: 400, body: { error: { code: 'invalid_connection_request' } } };
}

/*** Hide connection ownership and existence behind one caller-safe response. */
export function socialManagerConnectionMissing(code: string) {
  return { status: 404, body: { error: { code } } };
}

/*** Keep a trusted provider failure distinct from malformed connection input. */
export function socialManagerConnectionUnavailable() {
  return { status: 502, body: { error: { code: 'connection_unavailable' } } };
}

/*** Preserve the authorization middleware denial if a handler is invoked without it. */
export function socialManagerConnectionForbidden() {
  return { status: 403, body: { error: { code: 'forbidden' } } };
}
