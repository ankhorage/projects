import { randomUUID } from 'node:crypto';

import type { ApiHandler } from '@ankhorage/api';
import {
  type AuthorizationHealthSnapshot,
  cancelConnectAsync,
  completeConnectAsync,
  type DelegatedAuthorizationDependencies,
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

import type { SocialManagerCaller } from '../../../types/socialManager.js';
import type { ConnectionFileSystemStore } from '../adapters/createConnectionFileSystemStoreAsync.js';
import {
  isSocialManagerConnectionHealth,
  projectSocialManagerConnection,
  socialManagerConnectionForbidden as forbiddenResponse,
  socialManagerConnectionInvalid as invalidResponse,
  socialManagerConnectionMissing as missingResponse,
  socialManagerConnectionSuccess as successResponse,
  socialManagerConnectionUnavailable as unavailableResponse,
} from '../adapters/projectSocialManagerConnection.js';
import {
  readSocialManagerConnectionCallback,
  readSocialManagerConnectRequest,
  readSocialManagerDiscoveryRequirement,
  readSocialManagerTargetId,
  socialManagerReconnectInput,
} from '../domain/readSocialManagerConnectionRequest.js';
import {
  isSocialManagerConnectionOwner,
  socialManagerRevocationOperation,
} from '../domain/socialManagerConnectionIdentity.js';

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
      const start = caller && readSocialManagerConnectRequest(request.body, caller, randomUUID());
      return start
        ? successResponse(201, await startConnectAsync(authorization, start))
        : invalidResponse();
    }),
  };
}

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
  const callback = readSocialManagerConnectionCallback(body);
  if (!caller || !callback) return invalidResponse();
  const attempt = await store.delegatedAuthorizationRepository.loadAttemptAsync(callback.attemptId);
  if (!attempt || !isSocialManagerConnectionOwner(attempt, caller))
    return missingResponse('connection_not_found');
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
  if (!attempt || !isSocialManagerConnectionOwner(attempt, caller))
    return missingResponse('connection_not_found');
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
    ? successResponse(
        201,
        await retryConnectAsync(authorization, socialManagerReconnectInput(connection)),
      )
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
  return isSocialManagerConnectionHealth(connection, health)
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
  const requirement = connection && readSocialManagerDiscoveryRequirement(query, connection);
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
    operation: ReturnType<typeof socialManagerRevocationOperation>,
  ) => Promise<unknown>,
) {
  const connection = caller && (await loadConnectionAsync(store, caller, connectionId));
  const targetId = readSocialManagerTargetId(body);
  const target = connection?.targets.find((candidate) => candidate.targetId === targetId);
  return connection && target && targetId
    ? successResponse(
        200,
        await executeAsync(dependencies, socialManagerRevocationOperation(connection, targetId)),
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
  return successResponse(200, connections.map(projectSocialManagerConnection));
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
