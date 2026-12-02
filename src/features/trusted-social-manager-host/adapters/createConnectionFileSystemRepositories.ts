import { randomUUID } from 'node:crypto';

import type {
  ConnectionDescriptor,
  ConnectionRepositoryPort,
  ConnectionTargetDiscoveryPort,
  DelegatedAuthorizationAttempt,
  DelegatedAuthorizationRepositoryPort,
  ManagedConnection,
  RevocationRecord,
  RevocationRepositoryPort,
  StartConnectInput,
} from '@ankhorage/connection';

import type { ConnectionFileSystemDocument } from './createConnectionFileSystemStoreAsync.js';

export type ConnectionFileSystemMutationAsync = <Value>(
  operation: (
    document: ConnectionFileSystemDocument,
  ) => readonly [ConnectionFileSystemDocument, Value],
) => Promise<Value>;

type CreateRepositoriesInput = Readonly<{
  documentPath: string;
  mutateAsync: ConnectionFileSystemMutationAsync;
  readDocumentAsync: (path: string) => Promise<ConnectionFileSystemDocument>;
}>;

/*** Construct Connection ports over one validated, atomically rewritten state document. */
export function createConnectionFileSystemRepositories(input: CreateRepositoriesInput): Readonly<{
  delegatedAuthorizationRepository: DelegatedAuthorizationRepositoryPort;
  connectionRepository: ConnectionRepositoryPort;
  targetDiscovery: ConnectionTargetDiscoveryPort;
  revocationRepository: RevocationRepositoryPort;
}> {
  return {
    delegatedAuthorizationRepository: createDelegatedAuthorizationRepository(input),
    connectionRepository: createConnectionRepository(input),
    targetDiscovery: createTargetDiscovery(input),
    revocationRepository: createRevocationRepository(input),
  };
}

/*** Build the repository that owns authorization-attempt consumption and connection revisions. */
function createDelegatedAuthorizationRepository(
  input: CreateRepositoriesInput,
): DelegatedAuthorizationRepositoryPort {
  return {
    createAttemptAsync: (value) => createAttemptAsync(input.mutateAsync, value),
    loadAttemptAsync: (attemptId) => loadAttemptAsync(input, attemptId),
    consumeAttemptAsync: (attemptId, now) =>
      transitionAttemptAsync(input.mutateAsync, attemptId, now, 'consumed'),
    cancelAttemptAsync: (attemptId, now) =>
      transitionAttemptAsync(input.mutateAsync, attemptId, now, 'cancelled'),
    loadConnectionAsync: (connectionId) => loadConnectionAsync(input, connectionId),
    saveConnectionAsync: (connection, expectedRevision) =>
      saveConnectionAsync(input.mutateAsync, connection, expectedRevision),
  };
}

/*** Persist one complete pending authorization attempt under the serialized state mutation. */
function createAttemptAsync(
  mutateAsync: ConnectionFileSystemMutationAsync,
  input: StartConnectInput,
): Promise<DelegatedAuthorizationAttempt> {
  assertBinding(input);
  const attempt: DelegatedAuthorizationAttempt = {
    ...input,
    attemptId: randomUUID(),
    purpose: input.purpose ?? 'connect',
    status: 'pending',
    expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
  };
  return mutateAsync((document) => [
    { ...document, attempts: [...document.attempts, attempt] },
    attempt,
  ]);
}

/*** Read an exact persisted delegated authorization attempt. */
async function loadAttemptAsync(
  input: CreateRepositoriesInput,
  attemptId: string,
): Promise<DelegatedAuthorizationAttempt | null> {
  return (
    (await input.readDocumentAsync(input.documentPath)).attempts.find(
      (attempt) => attempt.attemptId === attemptId,
    ) ?? null
  );
}

/*** Atomically transition exactly one pending and unexpired delegated attempt. */
function transitionAttemptAsync(
  mutateAsync: ConnectionFileSystemMutationAsync,
  attemptId: string,
  now: string,
  status: 'cancelled' | 'consumed',
): Promise<DelegatedAuthorizationAttempt | null> {
  return mutateAsync((document) => {
    const current = document.attempts.find((attempt) => attempt.attemptId === attemptId);
    if (current?.status !== 'pending') return [document, null];
    const nextStatus = Date.parse(current.expiresAt) <= Date.parse(now) ? 'expired' : status;
    const replacement = { ...current, status: nextStatus } as DelegatedAuthorizationAttempt;
    const attempts = document.attempts.map((attempt) =>
      attempt.attemptId === attemptId ? replacement : attempt,
    );
    return [{ ...document, attempts }, nextStatus === status ? replacement : null];
  });
}

/*** Read an exact managed connection from the durable document. */
async function loadConnectionAsync(
  input: CreateRepositoriesInput,
  connectionId: string,
): Promise<ManagedConnection | null> {
  return (
    (await input.readDocumentAsync(input.documentPath)).connections.find(
      (connection) => connection.connectionId === connectionId,
    ) ?? null
  );
}

/*** Compare and replace a managed connection only at its expected durable revision. */
function saveConnectionAsync(
  mutateAsync: ConnectionFileSystemMutationAsync,
  connection: ManagedConnection,
  expectedRevision: string | null,
): Promise<ManagedConnection | null> {
  assertManagedConnection(connection);
  return mutateAsync((document) => {
    const existing = document.connections.find(
      (item) => item.connectionId === connection.connectionId,
    );
    if ((existing?.revision ?? null) !== expectedRevision) return [document, null];
    const connections = existing
      ? document.connections.map((item) =>
          item.connectionId === connection.connectionId ? connection : item,
        )
      : [...document.connections, connection];
    return [{ ...document, connections }, connection];
  });
}

/*** Build the Connection read-only access port. */
function createConnectionRepository(input: CreateRepositoriesInput): ConnectionRepositoryPort {
  return {
    loadAsync: async (id) => {
      const connection = await loadConnectionAsync(input, id);
      return connection ? toConnectionDescriptor(connection) : null;
    },
  };
}

/*** Build the authorized target discovery port with exact authorization scope matching. */
function createTargetDiscovery(input: CreateRepositoriesInput): ConnectionTargetDiscoveryPort {
  return {
    discoverAuthorizedTargetsAsync: async (reference) => {
      const connection = await loadExactConnectionAsync(input, reference);
      return connection?.targets.filter((target) => matchesReference(target, reference)) ?? [];
    },
    resolveAuthorizedTargetAsync: async (reference) => {
      const connection = await loadExactConnectionAsync(input, reference);
      return connection?.targets.find((target) => matchesReference(target, reference)) ?? null;
    },
  };
}

/*** Build the durable exact-effect repository used by revocation recovery. */
function createRevocationRepository(input: CreateRepositoriesInput): RevocationRepositoryPort {
  return {
    loadAsync: async (effectId) =>
      (await input.readDocumentAsync(input.documentPath)).revocations.find(
        (record) => record.operation.effectId === effectId,
      ) ?? null,
    recordIntentAsync: (operation) => recordIntentAsync(input.mutateAsync, operation),
    saveAsync: (record) => saveRevocationAsync(input.mutateAsync, record),
  };
}

/*** Record the first exact revocation intent while retaining any recovery record. */
function recordIntentAsync(
  mutateAsync: ConnectionFileSystemMutationAsync,
  operation: RevocationRecord['operation'],
): Promise<RevocationRecord> {
  assertRevocationOperation(operation);
  return mutateAsync((document) => {
    const existing = document.revocations.find(
      (record) => record.operation.effectId === operation.effectId,
    );
    if (existing) return [document, existing];
    const record: RevocationRecord = { operation, state: 'revocation-pending' };
    return [{ ...document, revocations: [...document.revocations, record] }, record];
  });
}

/*** Persist a recovery state only for its original immutable revocation operation. */
function saveRevocationAsync(
  mutateAsync: ConnectionFileSystemMutationAsync,
  record: RevocationRecord,
): Promise<RevocationRecord> {
  assertRevocationRecord(record);
  return mutateAsync((document) => {
    const existing = document.revocations.find(
      (item) => item.operation.effectId === record.operation.effectId,
    );
    if (!existing || JSON.stringify(existing.operation) !== JSON.stringify(record.operation))
      throw new Error(
        'Revocation record operation is unknown or does not match its durable identity.',
      );
    const revocations = document.revocations.map((item) =>
      item.operation.effectId === record.operation.effectId ? record : item,
    );
    return [{ ...document, revocations }, record];
  });
}

/*** Validate the immutable binding dimensions shared by attempts and connections. */
function assertBinding(value: StartConnectInput): void {
  if (
    [
      value.tenantId,
      value.projectId,
      value.environmentId,
      value.actorId,
      value.connectionId,
      value.provider,
      ...value.requestedScopes,
    ].some((item) => !item.trim()) ||
    value.requestedScopes.length === 0
  )
    throw new Error('Connection binding is incomplete.');
}

/*** Validate a managed connection before it enters durable state. */
function assertManagedConnection(value: ManagedConnection): void {
  if (!value.connectionId.trim() || !value.revision.trim())
    throw new Error('Managed connection is invalid.');
}

/*** Translate Connection's managed reconnect state into the read-only access contract. */
function toConnectionDescriptor(connection: ManagedConnection): ConnectionDescriptor {
  return {
    id: connection.connectionId,
    provider: connection.provider,
    accountId: connection.accountId,
    status:
      connection.status === 'connected'
        ? 'connected'
        : connection.status === 'disconnected'
          ? 'disconnected'
          : 'expired',
    scopes: connection.grantedScopes,
    authorizationRef: connection.authorizationRef,
  };
}

/*** Load a connection only when every requested authorization dimension agrees. */
async function loadExactConnectionAsync(
  input: CreateRepositoriesInput,
  reference: Readonly<{
    connectionId: string;
    tenantId: string;
    projectId: string;
    environmentId: string;
    actorId: string;
    provider: string;
    accountId: string;
  }>,
): Promise<ManagedConnection | null> {
  const connection = await loadConnectionAsync(input, reference.connectionId);
  const connectionReference = {
    tenantId: reference.tenantId,
    projectId: reference.projectId,
    environmentId: reference.environmentId,
    actorId: reference.actorId,
    provider: reference.provider,
    connectionId: reference.connectionId,
    accountId: reference.accountId,
  };
  return connection && matchesReference(connection, connectionReference) ? connection : null;
}

/*** Compare every authorization dimension without allowing partial identity matches. */
function matchesReference(
  value: Readonly<{
    tenantId: string;
    projectId: string;
    environmentId: string;
    actorId: string;
    provider: string;
    connectionId: string;
    accountId: string;
    targetId?: string;
  }>,
  reference: Readonly<{
    tenantId: string;
    projectId: string;
    environmentId: string;
    actorId: string;
    provider: string;
    connectionId: string;
    accountId: string;
    targetId?: string;
  }>,
): boolean {
  return (
    value.tenantId === reference.tenantId &&
    value.projectId === reference.projectId &&
    value.environmentId === reference.environmentId &&
    value.actorId === reference.actorId &&
    value.provider === reference.provider &&
    value.connectionId === reference.connectionId &&
    value.accountId === reference.accountId &&
    (reference.targetId === undefined || value.targetId === reference.targetId)
  );
}

/*** Reject incomplete revocation effects before making their intent durable. */
function assertRevocationOperation(value: RevocationRecord['operation']): void {
  if (
    [
      value.effectId,
      value.tenantId,
      value.projectId,
      value.environmentId,
      value.actorId,
      value.provider,
      value.authorizationId,
      value.connectionId,
      value.accountId,
      value.targetId,
    ].some((item) => !item.trim())
  )
    throw new Error('Revocation operation is incomplete.');
}

/*** Guard state updates from swapping the immutable revocation operation. */
function assertRevocationRecord(value: RevocationRecord): void {
  if (!value.operation.effectId.trim()) throw new Error('Revocation record is invalid.');
}
