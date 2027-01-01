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

import type {
  SocialManagerAuthorizationProvenance,
  SocialManagerCaller,
} from '../../../types/socialManager.js';
import type { SocialManagerConnectionOperations } from '../../../types/socialManagerConnection.js';
import type { ConnectionFileSystemStore } from '../adapters/createConnectionFileSystemStoreAsync.js';
import { loadCallerConnectionAsync } from '../adapters/loadCallerConnectionAsync.js';
import {
  socialManagerConnectionForbidden as forbiddenResponse,
  socialManagerConnectionInvalid as invalidResponse,
  isSocialManagerConnectionHealth,
  socialManagerConnectionProvenanceMismatch as mismatchResponse,
  socialManagerConnectionMissing as missingResponse,
  projectSocialManagerConnection,
  socialManagerConnectionResultSuccess as resultResponse,
  socialManagerConnectionSuccess as successResponse,
  socialManagerConnectionUnavailable as unavailableResponse,
} from '../adapters/projectSocialManagerConnection.js';
import { recordSocialManagerConnectionProvenance } from '../adapters/recordSocialManagerConnectionProvenance.js';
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

import { unavailableSocialManagerConnectionOperations } from './unavailableSocialManagerConnectionOperations.js';

export type SocialManagerConnectionHostDependencies = Readonly<{
  authorization: DelegatedAuthorizationDependencies['adapter'];
  authorizationProvenance: SocialManagerAuthorizationProvenance;
  now: DelegatedAuthorizationDependencies['now'];
  revocation: Omit<RevocationDependencies, 'repository'>;
  store: ConnectionFileSystemStore;
  providerAvailable?: boolean;
  healthAsync: (connection: ManagedConnection) => Promise<AuthorizationHealthSnapshot>;
}>;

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
  const operations = {
    ...createConnectionStartOperations(input, authorization, callerOf),
    ...createConnectionLifecycleOperations(input, authorization, callerOf),
    ...createConnectionReadOperations(input, callerOf),
    ...createConnectionRevocationOperations(input.store, revocation, callerOf),
  };
  return input.providerAvailable === false
    ? unavailableSocialManagerConnectionOperations(operations)
    : operations;
}
function createConnectionStartOperations(
  input: SocialManagerConnectionHostDependencies,
  authorization: DelegatedAuthorizationDependencies,
  callerOf: (request: Parameters<ApiHandler>[0]) => SocialManagerCaller | undefined,
): SocialManagerConnectionOperations {
  return {
    'projects.social.connections.list': readOperation(async (request) => {
      const caller = callerOf(request);
      if (!caller) return forbiddenResponse();
      const connections = await input.store.listConnectionsAsync(caller);
      return successResponse(200, connections.map(projectSocialManagerConnection));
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
  input: SocialManagerConnectionHostDependencies,
  authorization: DelegatedAuthorizationDependencies,
  callerOf: (request: Parameters<ApiHandler>[0]) => SocialManagerCaller | undefined,
): SocialManagerConnectionOperations {
  const { store } = input;
  return {
    'projects.social.connections.complete': createOperation(async (request) =>
      completeConnectionAsync(input, authorization, callerOf(request), request.body),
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
        input,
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
        input,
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
  { authorizationProvenance, store }: SocialManagerConnectionHostDependencies,
  authorization: DelegatedAuthorizationDependencies,
  caller: SocialManagerCaller | undefined,
  body: unknown,
) {
  const callback = readSocialManagerConnectionCallback(body);
  if (!caller || !callback) return invalidResponse();
  const attempt = await store.delegatedAuthorizationRepository.loadAttemptAsync(callback.attemptId);
  if (!attempt || !isSocialManagerConnectionOwner(attempt, caller))
    return missingResponse('connection_not_found');
  const recording = recordSocialManagerConnectionProvenance(authorization, authorizationProvenance);
  return resultResponse(await completeConnectAsync(recording, callback));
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
  const connection = caller && (await loadCallerConnectionAsync(store, caller, connectionId));
  return connection
    ? successResponse(
        201,
        await retryConnectAsync(authorization, socialManagerReconnectInput(connection)),
      )
    : missingResponse('connection_not_found');
}

/*** Refresh only a durable connection bound to the authenticated caller. */
async function refreshCallerConnectionAsync(
  { authorizationProvenance, store }: SocialManagerConnectionHostDependencies,
  authorization: DelegatedAuthorizationDependencies,
  caller: SocialManagerCaller | undefined,
  connectionId: string | undefined,
) {
  const connection = caller && (await loadCallerConnectionAsync(store, caller, connectionId));
  if (!connection) return missingResponse('connection_not_found');
  if (connection.authorizationProvenance !== authorizationProvenance) return mismatchResponse();
  return resultResponse(await refreshConnectionAsync(authorization, connection.connectionId));
}

/*** Return health only after the injected provider adapter confirms the same authorization binding. */
async function readConnectionHealthAsync(
  input: SocialManagerConnectionHostDependencies,
  caller: SocialManagerCaller | undefined,
  connectionId: string | undefined,
) {
  const connection = caller && (await loadCallerConnectionAsync(input.store, caller, connectionId));
  if (!connection) return missingResponse('connection_not_found');
  if (connection.authorizationProvenance !== input.authorizationProvenance)
    return mismatchResponse();
  const health = await input.healthAsync(connection);
  return isSocialManagerConnectionHealth(connection, health)
    ? successResponse(200, evaluateAuthorizationHealth(health, connection.grantedScopes))
    : unavailableResponse();
}

/*** Discover only targets below the caller's current durable connection. */
async function discoverDestinationsAsync(
  { authorizationProvenance, store }: SocialManagerConnectionHostDependencies,
  caller: SocialManagerCaller | undefined,
  connectionId: string | undefined,
  query: Readonly<Record<string, readonly string[] | string>>,
) {
  const connection = caller && (await loadCallerConnectionAsync(store, caller, connectionId));
  if (connection && connection.authorizationProvenance !== authorizationProvenance)
    return mismatchResponse();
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
  const connection = caller && (await loadCallerConnectionAsync(store, caller, connectionId));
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
function readOperation(handler: ApiHandler): SocialManagerConnectionOperations[string] {
  return { intent: 'read', method: 'GET', handler: safeHandler(handler) };
}

/*** Wrap a create operation so Connection lifecycle effects retain their declared HTTP method. */
function createOperation(handler: ApiHandler): SocialManagerConnectionOperations[string] {
  return { intent: 'create', method: 'POST', handler: safeHandler(handler) };
}

/*** Wrap a delete operation so revocation effects retain their declared HTTP method. */
function deleteOperation(handler: ApiHandler): SocialManagerConnectionOperations[string] {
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
