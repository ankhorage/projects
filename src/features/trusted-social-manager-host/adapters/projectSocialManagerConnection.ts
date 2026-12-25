import type {
  AuthorizationHealthSnapshot,
  ConnectionSnapshot,
  ManagedConnection,
} from '@ankhorage/connection';

import type { SocialManagerConnectionRecord } from '../../../types/socialManager.js';

/*** Project a caller-owned connection and its recorded provenance without authorization data. */
export function projectSocialManagerConnection(connection: SocialManagerConnectionRecord) {
  return {
    authorizationProvenance: readProvenance(connection.authorizationProvenance),
    connectionId: connection.connectionId,
    provider: connection.provider,
    accountId: connection.accountId,
    status: connection.status,
    scopes: connection.grantedScopes,
    revision: connection.revision,
  };
}

/*** Redact a use-case result that carries a durable connection; pass other states through. */
export function socialManagerConnectionResultSuccess<State extends object>(
  result: ConnectionSnapshot | State,
) {
  return socialManagerConnectionSuccess(
    200,
    'connection' in result
      ? { connection: projectSocialManagerConnection(result.connection) }
      : result,
  );
}

/*** Refuse to use a connection this host's authorization boundary did not establish. */
export function socialManagerConnectionProvenanceMismatch() {
  return { status: 409, body: { error: { code: 'connection_provenance_mismatch' } } };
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

/*** Report anything other than a recorded provenance as unknown. */
function readProvenance(value: unknown) {
  return value === 'local-fixture' || value === 'provider' ? value : 'unknown';
}
