import type { DelegatedAuthorizationProvider, ManagedConnection } from '@ankhorage/connection';
import { isRecord } from '@ankhorage/utility/object';

import type { SocialManagerCaller } from '../../../types/socialManager.js';

/*** Parse a narrow connection request while always retaining the authenticated caller identity. */
export function readSocialManagerConnectRequest(
  body: unknown,
  caller: SocialManagerCaller,
  connectionId: string,
) {
  if (!isRecord(body) || !isProvider(body.provider) || !isStringArray(body.requestedScopes))
    return undefined;
  return {
    ...caller,
    connectionId,
    provider: body.provider,
    requestedScopes: body.requestedScopes,
  };
}

/*** Parse the opaque provider callback envelope without interpreting provider-owned payload data. */
export function readSocialManagerConnectionCallback(body: unknown) {
  return isRecord(body) && typeof body.attemptId === 'string' && typeof body.payload === 'string'
    ? { attemptId: body.attemptId, payload: body.payload }
    : undefined;
}

/*** Parse an authorized target discovery requirement below a trusted durable connection. */
export function readSocialManagerDiscoveryRequirement(
  query: Readonly<Record<string, string | readonly string[]>>,
  connection: ManagedConnection,
) {
  const { operation } = query;
  return typeof operation === 'string' && operation.trim()
    ? {
        connection: socialManagerConnectionReference(connection),
        operation,
        roles: splitQuery(query.roles),
        scopes: splitQuery(query.scopes),
      }
    : undefined;
}

/*** Read an opaque target identifier that is later resolved below a caller-owned connection. */
export function readSocialManagerTargetId(body: unknown): string | undefined {
  return isRecord(body) && typeof body.targetId === 'string' && body.targetId.trim()
    ? body.targetId
    : undefined;
}

/*** Build the durable identity shared by target discovery and revocation use cases. */
export function socialManagerConnectionReference(connection: ManagedConnection) {
  return {
    tenantId: connection.tenantId,
    projectId: connection.projectId,
    environmentId: connection.environmentId,
    actorId: connection.actorId,
    provider: connection.provider,
    connectionId: connection.connectionId,
    accountId: connection.accountId,
  };
}

/*** Build a reconnect request from durable connection ownership rather than client supplied state. */
export function socialManagerReconnectInput(connection: ManagedConnection) {
  return {
    tenantId: connection.tenantId,
    projectId: connection.projectId,
    environmentId: connection.environmentId,
    actorId: connection.actorId,
    connectionId: connection.connectionId,
    provider: connection.provider,
    requestedScopes: connection.grantedScopes,
  };
}

/*** Admit only the released delegated-authorization providers. */
function isProvider(value: unknown): value is DelegatedAuthorizationProvider {
  return (
    value === 'facebook-login' ||
    value === 'instagram-login' ||
    value === 'linkedin' ||
    value === 'pinterest'
  );
}

/*** Reject empty or non-string requested scopes before authorization state is persisted. */
function isStringArray(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((item) => typeof item === 'string' && item.trim())
  );
}

/*** Split optional comma-separated query values into nonempty canonical requirement entries. */
function splitQuery(value: string | readonly string[] | undefined): readonly string[] {
  return (typeof value === 'string' ? value.split(',') : (value ?? [])).filter(
    (item) => item.trim().length > 0,
  );
}
