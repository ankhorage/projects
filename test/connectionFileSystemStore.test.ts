import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, test } from 'bun:test';

import { createConnectionFileSystemStoreAsync } from '../src/features/trusted-social-manager-host/adapters/createConnectionFileSystemStoreAsync.js';

const binding = {
  tenantId: 'tenant-a',
  projectId: 'project-a',
  environmentId: 'local',
  actorId: 'actor-a',
  connectionId: 'connection-a',
  provider: 'facebook-login' as const,
  requestedScopes: ['pages_manage_posts'],
};

describe('Connection filesystem store', () => {
  test('recovers persisted attempts, connections, and revocation state after restart', async () => {
    const directory = await createDirectoryAsync();
    try {
      const first = await createConnectionFileSystemStoreAsync(directory);
      const attempt = await first.delegatedAuthorizationRepository.createAttemptAsync(binding);
      const connection = createConnection();
      await first.delegatedAuthorizationRepository.saveConnectionAsync(connection, null);
      const operation = createOperation();
      await first.revocationRepository.recordIntentAsync(operation);
      const reopened = await createConnectionFileSystemStoreAsync(directory);
      expect(
        await reopened.delegatedAuthorizationRepository.loadAttemptAsync(attempt.attemptId),
      ).toEqual(attempt);
      expect(
        await reopened.delegatedAuthorizationRepository.loadConnectionAsync(
          connection.connectionId,
        ),
      ).toEqual(connection);
      expect(await reopened.revocationRepository.loadAsync(operation.effectId)).toEqual({
        operation,
        state: 'revocation-pending',
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test('atomically consumes and cancels attempts exactly once', async () => {
    const directory = await createDirectoryAsync();
    try {
      const store = await createConnectionFileSystemStoreAsync(directory);
      const first = await store.delegatedAuthorizationRepository.createAttemptAsync(binding);
      const second = await store.delegatedAuthorizationRepository.createAttemptAsync({
        ...binding,
        connectionId: 'connection-b',
      });
      const claims = await Promise.allSettled([
        store.delegatedAuthorizationRepository.consumeAttemptAsync(
          first.attemptId,
          '2026-12-02T00:00:00.000Z',
        ),
        store.delegatedAuthorizationRepository.consumeAttemptAsync(
          first.attemptId,
          '2026-12-02T00:00:00.000Z',
        ),
      ]);
      expect(claims.filter((claim) => claim.status === 'fulfilled' && claim.value).length).toBe(1);
      expect(
        await store.delegatedAuthorizationRepository.cancelAttemptAsync(
          second.attemptId,
          '2026-12-02T00:00:00.000Z',
        ),
      ).toMatchObject({ status: 'cancelled' });
      expect(
        await store.delegatedAuthorizationRepository.cancelAttemptAsync(
          second.attemptId,
          '2026-12-02T00:00:00.000Z',
        ),
      ).toBeNull();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test('rejects stale connection revisions and isolates exact authorized targets', async () => {
    const directory = await createDirectoryAsync();
    try {
      const store = await createConnectionFileSystemStoreAsync(directory);
      const connection = createConnection();
      await store.delegatedAuthorizationRepository.saveConnectionAsync(connection, null);
      expect(
        await store.delegatedAuthorizationRepository.saveConnectionAsync(
          { ...connection, revision: 'revision-2' },
          'stale',
        ),
      ).toBeNull();
      expect(
        await store.targetDiscovery.resolveAuthorizedTargetAsync({
          ...targetReference(),
          tenantId: 'tenant-b',
        }),
      ).toBeNull();
      expect(
        await store.targetDiscovery.resolveAuthorizedTargetAsync(targetReference()),
      ).toMatchObject({ targetId: 'page-a' });
      expect(
        await store.targetDiscovery.discoverAuthorizedTargetsAsync(targetReference()),
      ).toHaveLength(1);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test('keeps revocation intent recoverable and exact across retries', async () => {
    const directory = await createDirectoryAsync();
    try {
      const store = await createConnectionFileSystemStoreAsync(directory);
      const operation = createOperation();
      const intent = await store.revocationRepository.recordIntentAsync(operation);
      const remote = {
        ...intent,
        state: 'remote-revoked' as const,
        remoteEvidenceId: 'evidence-a',
      };
      await store.revocationRepository.saveAsync(remote);
      expect(await store.revocationRepository.recordIntentAsync(operation)).toEqual(remote);
      await expect(
        store.revocationRepository.saveAsync({
          ...remote,
          operation: { ...operation, targetId: 'other' },
        }),
      ).rejects.toThrow('does not match');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

/*** Create an isolated private filesystem directory for one persistence test. */
async function createDirectoryAsync(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'connection-store-'));
}

/*** Build one credential-free managed connection with a provider-confirmed target. */
function createConnection() {
  return {
    ...binding,
    accountId: 'account-a',
    authorizationId: 'authorization-a',
    authorizationRef: 'secret-ref-a',
    grantedScopes: ['pages_manage_posts'],
    status: 'connected' as const,
    revision: 'revision-1',
    targets: [
      {
        ...targetReference(),
        connectionStatus: 'connected' as const,
        roles: ['ADMIN'],
        scopes: ['pages_manage_posts'],
        capabilities: [{ operation: 'publish', status: 'confirmed' as const }],
      },
    ],
  };
}

/*** Build the complete identity needed to select exactly one provider target. */
function targetReference() {
  return {
    tenantId: 'tenant-a',
    projectId: 'project-a',
    environmentId: 'local',
    actorId: 'actor-a',
    provider: 'facebook-login',
    connectionId: 'connection-a',
    accountId: 'account-a',
    targetId: 'page-a',
  };
}

/*** Build one exact durable revocation effect identity. */
function createOperation() {
  return { ...targetReference(), effectId: 'effect-a', authorizationId: 'authorization-a' };
}
