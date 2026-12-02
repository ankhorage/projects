import { randomUUID } from 'node:crypto';

import type { ApiHandler } from '@ankhorage/api';
import {
  type AuthorizationHealthSnapshot,
  cancelConnectAsync,
  completeConnectAsync,
  type DelegatedAuthorizationDependencies,
  type DelegatedAuthorizationProvider,
  disconnectConnectionAsync,
  discoverAuthorizedTargetsAsync,
  evaluateAuthorizationHealth,
  type ManagedConnection,
  reconcileRevocationAsync,
  refreshConnectionAsync,
  retryConnectAsync,
  type RevocationDependencies,
  startConnectAsync,
} from '@ankhorage/connection';
import { isRecord } from '@ankhorage/utility/object';

import type { SocialManagerCaller } from '../../../types/socialManager.js';
import type { ConnectionFileSystemStore } from '../adapters/createConnectionFileSystemStoreAsync.js';

export type SocialManagerConnectionHostDependencies = Readonly<{
  store: ConnectionFileSystemStore;
  authorization: DelegatedAuthorizationDependencies['adapter'];
  now: DelegatedAuthorizationDependencies['now'];
  healthAsync: (connection: ManagedConnection) => Promise<AuthorizationHealthSnapshot>;
  revocation: Omit<RevocationDependencies, 'repository'>;
}>;

type ConnectionOperation = Readonly<{
  intent: 'action' | 'create' | 'delete' | 'read' | 'update';
  method: 'DELETE' | 'GET' | 'POST';
  handler: ApiHandler;
}>;

export type SocialManagerConnectionOperations = Readonly<Record<string, ConnectionOperation>>;

/*** Bind released Connection use cases to verified caller identity and redacted HTTP projections. */
export function createSocialManagerConnectionOperations(
  input: SocialManagerConnectionHostDependencies,
  callerOf: (request: Parameters<ApiHandler>[0]) => SocialManagerCaller | undefined,
): SocialManagerConnectionOperations {
  const authorization = {
    repository: input.store.delegatedAuthorizationRepository,
    adapter: input.authorization,
    now: input.now,
  } satisfies DelegatedAuthorizationDependencies;
  const revocation = {
    ...input.revocation,
    repository: input.store.revocationRepository,
  } satisfies RevocationDependencies;
  return {
    ...createConnectionStartOperations(input.store, authorization, callerOf),
    ...createConnectionLifecycleOperations(input.store, authorization, callerOf),
    ...createConnectionReadOperations(input, callerOf),
    ...createConnectionRevocationOperations(input.store, revocation, callerOf),
  };
}

/*** Bind listing and connection initiation to the caller authenticated for this request. */
function createConnectionStartOperations(
  store: ConnectionFileSystemStore,
  authorization: DelegatedAuthorizationDependencies,
  callerOf: (request: Parameters<ApiHandler>[0]) => SocialManagerCaller | undefined,
): SocialManagerConnectionOperations {
  return {
    'projects.social.connections.list': readOperation(async (request) => {
      const caller = callerOf(request);
      return caller ? listConnectionsAsync(store, caller) : forbiddenResponse();
    }),
    'projects.social.connections.connect': createOperation(async (request) => {
      const caller = callerOf(request);
      const start = caller && readConnectRequest(request.body, caller);
      return start
        ? successResponse(201, await startConnectAsync(authorization, start))
        : invalidResponse();
    }),
  };
}

/*** Bind completion, cancellation, reconnect, and refresh to exact caller-owned state. */
function createConnectionLifecycleOperations(
  store: ConnectionFileSystemStore,
  authorization: DelegatedAuthorizationDependencies,
  callerOf: (request: Parameters<ApiHandler>[0]) => SocialManagerCaller | undefined,
): SocialManagerConnectionOperations {
  return {
    'projects.social.connections.complete': createOperation(async (request) =>
      completeConnectionAsync(store, authorization, callerOf(request), request.body),
    ),
    'projects.social.connections.cancel': deleteOperation(async (request) =>
      cancelConnectionAsync(store, authorization, callerOf(request), request.params.attemptId),
    ),
    'projects.social.connections.reconnect': createOperation(async (request) =>
      reconnectConnectionAsync(
        store,
        authorization,
        callerOf(request),
        request.params.connectionId,
      ),
    ),
    'projects.social.connections.refresh': createOperation(async (request) =>
      refreshCallerConnectionAsync(
        store,
        authorization,
        callerOf(request),
        request.params.connectionId,
      ),
    ),
  };
}

/*** Bind health and destination discovery to currently caller-owned connection state. */
function createConnectionReadOperations(
  input: SocialManagerConnectionHostDependencies,
  callerOf: (request: Parameters<ApiHandler>[0]) => SocialManagerCaller | undefined,
): SocialManagerConnectionOperations {
  return {
    'projects.social.connections.health': readOperation(async (request) =>
      readConnectionHealthAsync(input, callerOf(request), request.params.connectionId),
    ),
    'projects.social.connections.destinations.list': readOperation(async (request) =>
      discoverDestinationsAsync(
        input.store,
        callerOf(request),
        request.params.connectionId,
        request.query,
      ),
    ),
  };
}

/*** Bind disconnect and recovery to one durable caller-owned revocation identity. */
function createConnectionRevocationOperations(
  store: ConnectionFileSystemStore,
  revocation: RevocationDependencies,
  callerOf: (request: Parameters<ApiHandler>[0]) => SocialManagerCaller | undefined,
): SocialManagerConnectionOperations {
  return {
    'projects.social.connections.disconnect': deleteOperation(async (request) =>
      revokeConnectionAsync(
        store,
        revocation,
        callerOf(request),
        request.params.connectionId,
        request.body,
        disconnectConnectionAsync,
      ),
    ),
    'projects.social.connections.revocation.reconcile': createOperation(async (request) =>
      revokeConnectionAsync(
        store,
        revocation,
        callerOf(request),
        request.params.connectionId,
        request.body,
        reconcileRevocationAsync,
      ),
    ),
  };
}

/*** Complete only an attempt whose immutable binding belongs to the authenticated caller. */
async function completeConnectionAsync(
  store: ConnectionFileSystemStore,
  authorization: DelegatedAuthorizationDependencies,
  caller: SocialManagerCaller | undefined,
  body: unknown,
) {
  const callback = readCallback(body);
  if (!caller || !callback) return invalidResponse();
  const attempt = await store.delegatedAuthorizationRepository.loadAttemptAsync(callback.attemptId);
  if (!attempt || !sameCaller(attempt, caller)) return missingResponse('connection_not_found');
  return successResponse(200, await completeConnectAsync(authorization, callback));
}

/*** Cancel only a pending authorization attempt owned by the authenticated caller. */
async function cancelConnectionAsync(
  store: ConnectionFileSystemStore,
  authorization: DelegatedAuthorizationDependencies,
  caller: SocialManagerCaller | undefined,
  attemptId: string | undefined,
) {
  if (!caller || !attemptId) return invalidResponse();
  const attempt = await store.delegatedAuthorizationRepository.loadAttemptAsync(attemptId);
  if (!attempt || !sameCaller(attempt, caller)) return missingResponse('connection_not_found');
  return successResponse(200, await cancelConnectAsync(authorization, attemptId));
}

/*** Reconnect only a durable connection bound to the authenticated caller. */
async function reconnectConnectionAsync(
  store: ConnectionFileSystemStore,
  authorization: DelegatedAuthorizationDependencies,
  caller: SocialManagerCaller | undefined,
  connectionId: string | undefined,
) {
  const connection = caller && (await loadConnectionAsync(store, caller, connectionId));
  return connection
    ? successResponse(201, await retryConnectAsync(authorization, reconnectInput(connection)))
    : missingResponse('connection_not_found');
}

/*** Refresh only a durable connection bound to the authenticated caller. */
async function refreshCallerConnectionAsync(
  store: ConnectionFileSystemStore,
  authorization: DelegatedAuthorizationDependencies,
  caller: SocialManagerCaller | undefined,
  connectionId: string | undefined,
) {
  const connection = caller && (await loadConnectionAsync(store, caller, connectionId));
  return connection
    ? successResponse(200, await refreshConnectionAsync(authorization, connection.connectionId))
    : missingResponse('connection_not_found');
}

/*** Return health only after the injected provider adapter confirms the same authorization binding. */
async function readConnectionHealthAsync(
  input: SocialManagerConnectionHostDependencies,
  caller: SocialManagerCaller | undefined,
  connectionId: string | undefined,
) {
  const connection = caller && (await loadConnectionAsync(input.store, caller, connectionId));
  if (!connection) return missingResponse('connection_not_found');
  const health = await input.healthAsync(connection);
  return sameConnectionHealth(connection, health)
    ? successResponse(200, evaluateAuthorizationHealth(health, connection.grantedScopes))
    : unavailableResponse();
}

/*** Discover only targets below the caller's current durable connection. */
async function discoverDestinationsAsync(
  store: ConnectionFileSystemStore,
  caller: SocialManagerCaller | undefined,
  connectionId: string | undefined,
  query: Readonly<Record<string, string | readonly string[]>>,
) {
  const connection = caller && (await loadConnectionAsync(store, caller, connectionId));
  const requirement = connection && readDiscoveryRequirement(query, connection);
  return connection && requirement
    ? successResponse(200, await discoverAuthorizedTargetsAsync(store.targetDiscovery, requirement))
    : invalidResponse();
}

/*** Execute one released revocation use case for a caller-owned connection and target. */
async function revokeConnectionAsync(
  store: ConnectionFileSystemStore,
  dependencies: RevocationDependencies,
  caller: SocialManagerCaller | undefined,
  connectionId: string | undefined,
  body: unknown,
  executeAsync: (
    input: RevocationDependencies,
    operation: ReturnType<typeof revocationOperation>,
  ) => Promise<unknown>,
) {
  const connection = caller && (await loadConnectionAsync(store, caller, connectionId));
  const targetId = readTargetId(body);
  const target = connection?.targets.find((candidate) => candidate.targetId === targetId);
  return connection && target && targetId
    ? successResponse(
        200,
        await executeAsync(dependencies, revocationOperation(connection, targetId)),
      )
    : missingResponse('connection_not_found');
}

/*** Wrap a read operation so invalid provider state remains a stable redacted service failure. */
function readOperation(handler: ApiHandler): ConnectionOperation {
  return { intent: 'read', method: 'GET', handler: safeHandler(handler) };
}

/*** Wrap a create operation so Connection lifecycle effects retain their declared HTTP method. */
function createOperation(handler: ApiHandler): ConnectionOperation {
  return { intent: 'create', method: 'POST', handler: safeHandler(handler) };
}

/*** Wrap a delete operation so revocation effects retain their declared HTTP method. */
function deleteOperation(handler: ApiHandler): ConnectionOperation {
  return { intent: 'delete', method: 'DELETE', handler: safeHandler(handler) };
}

/*** Convert released use-case failures into credential-safe host responses. */
function safeHandler(handler: ApiHandler): ApiHandler {
  return async (request, context) => {
    try {
      return await handler(request, context);
    } catch {
      return unavailableResponse();
    }
  };
}

/*** List only the authenticated caller's account projections without authorization references. */
async function listConnectionsAsync(store: ConnectionFileSystemStore, caller: SocialManagerCaller) {
  const connections = await store.listConnectionsAsync(caller);
  return successResponse(
    200,
    connections.map((connection) => ({
      connectionId: connection.connectionId,
      provider: connection.provider,
      accountId: connection.accountId,
      status: connection.status,
      scopes: connection.grantedScopes,
      revision: connection.revision,
    })),
  );
}

/*** Generate a server-owned connection identity from a narrow provider and scope request. */
function readConnectRequest(body: unknown, caller: SocialManagerCaller) {
  if (!isRecord(body) || !isProvider(body.provider) || !isStringArray(body.requestedScopes))
    return undefined;
  return {
    ...caller,
    connectionId: randomUUID(),
    provider: body.provider,
    requestedScopes: body.requestedScopes,
  };
}

/*** Read the opaque callback transport while rejecting non-string provider protocol payloads. */
function readCallback(body: unknown) {
  return isRecord(body) && typeof body.attemptId === 'string' && typeof body.payload === 'string'
    ? { attemptId: body.attemptId, payload: body.payload }
    : undefined;
}

/*** Load a connection only when it belongs to the caller selected by authenticated request handling. */
async function loadConnectionAsync(
  store: ConnectionFileSystemStore,
  caller: SocialManagerCaller,
  connectionId: string | undefined,
) {
  if (!connectionId) return undefined;
  return (await store.listConnectionsAsync(caller)).find(
    (connection) => connection.connectionId === connectionId,
  );
}

/*** Reuse the durable account binding when creating a reconnect attempt. */
function reconnectInput(connection: ManagedConnection) {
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

/*** Require a narrow provider operation and only serializable roles and scopes for discovery. */
function readDiscoveryRequirement(
  query: Readonly<Record<string, string | readonly string[]>>,
  connection: ManagedConnection,
) {
  const { operation } = query;
  const roles = splitQuery(query.roles);
  const scopes = splitQuery(query.scopes);
  return typeof operation === 'string' && operation.trim()
    ? {
        connection: connectionReference(connection),
        operation,
        roles,
        scopes,
      }
    : undefined;
}

/*** Build one exact durable revocation effect rather than accepting client authorization identities. */
function revocationOperation(connection: ManagedConnection, targetId: string) {
  return {
    ...connectionReference(connection),
    targetId,
    authorizationId: connection.authorizationId,
    effectId: `social-revocation:${connection.connectionId}:${connection.authorizationId}:${targetId}`,
  };
}

/*** Project the immutable authorization dimensions shared by discovery and revocation. */
function connectionReference(connection: ManagedConnection) {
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

/*** Ensure a trusted health adapter cannot substitute a different authorization or target. */
function sameConnectionHealth(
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

/*** Compare the caller to durable attempted or connected ownership without partial scope matching. */
function sameCaller(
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

/*** Split optional comma-separated query values into nonempty canonical requirement entries. */
function splitQuery(value: string | readonly string[] | undefined): readonly string[] {
  return (typeof value === 'string' ? value.split(',') : (value ?? [])).filter(
    (item) => item.trim().length > 0,
  );
}

/*** Read a target selection only as an opaque identifier beneath a server-owned connection. */
function readTargetId(body: unknown): string | undefined {
  return isRecord(body) && typeof body.targetId === 'string' && body.targetId.trim()
    ? body.targetId
    : undefined;
}

/*** Admit only the four released delegated authorization provider identifiers. */
function isProvider(value: unknown): value is DelegatedAuthorizationProvider {
  return (
    value === 'facebook-login' ||
    value === 'instagram-login' ||
    value === 'linkedin' ||
    value === 'pinterest'
  );
}

/*** Reject malformed scope selections before Connection persists an authorization attempt. */
function isStringArray(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((item) => typeof item === 'string' && item.trim())
  );
}

/*** Project a successful result through a uniform response envelope. */
function successResponse(status: number, body: unknown) {
  return { status, body };
}

/*** Return a stable validation error without echoing untrusted authorization input. */
function invalidResponse() {
  return { status: 400, body: { error: { code: 'invalid_connection_request' } } };
}

/*** Hide whether a resource belongs to a different actor, tenant, project, or environment. */
function missingResponse(code: string) {
  return { status: 404, body: { error: { code } } };
}

/*** Keep an unavailable trusted provider boundary distinct from malformed client input. */
function unavailableResponse() {
  return { status: 502, body: { error: { code: 'connection_unavailable' } } };
}

/*** Preserve the authorization middleware's deny response if a handler is ever reached without it. */
function forbiddenResponse() {
  return { status: 403, body: { error: { code: 'forbidden' } } };
}
