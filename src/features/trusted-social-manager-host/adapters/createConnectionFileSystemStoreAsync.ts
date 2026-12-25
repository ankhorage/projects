import { constants, lstat, mkdir, open } from 'node:fs/promises';
import { join } from 'node:path';

import type {
  ConnectionRepositoryPort,
  ConnectionTargetDiscoveryPort,
  DelegatedAuthorizationAttempt,
  DelegatedAuthorizationRepositoryPort,
  RevocationRecord,
  RevocationRepositoryPort,
} from '@ankhorage/connection';
import { createKeyedAsyncMutex } from '@ankhorage/utility/concurrency';
import { isMissingPathError, writeJsonFileAtomic } from '@ankhorage/utility/node/fs';
import { isRecord } from '@ankhorage/utility/object';

import type { SocialManagerConnectionRecord } from '../../../types/socialManager.js';

import {
  type ConnectionFileSystemMutationAsync,
  createConnectionFileSystemRepositories,
} from './createConnectionFileSystemRepositories.js';

export type ConnectionFileSystemStore = Readonly<{
  connectionRepository: ConnectionRepositoryPort;
  delegatedAuthorizationRepository: DelegatedAuthorizationRepositoryPort;
  revocationRepository: RevocationRepositoryPort;
  targetDiscovery: ConnectionTargetDiscoveryPort;
  listConnectionsAsync: (
    scope: Readonly<{
      actorId: string;
      environmentId: string;
      projectId: string;
      tenantId: string;
    }>,
  ) => Promise<readonly SocialManagerConnectionRecord[]>;
}>;

export type ConnectionFileSystemDocument = Readonly<{
  attempts: readonly DelegatedAuthorizationAttempt[];
  connections: readonly SocialManagerConnectionRecord[];
  revocations: readonly RevocationRecord[];
  version: 1;
}>;

/***
 * Create private single-writer filesystem persistence for Connection's credential-free ports.
 * The directory is assigned to one process and one adapter instance; cross-process writers are
 * deliberately unsupported and require a database adapter with external coordination.
 */
export async function createConnectionFileSystemStoreAsync(
  directory: string,
): Promise<ConnectionFileSystemStore> {
  const root = join(directory, 'connection');
  await mkdir(root, { recursive: true, mode: 0o700 });
  const stat = await lstat(root);
  if (!stat.isDirectory() || (stat.mode & 0o077) !== 0) {
    throw new Error('Connection storage directory must be private.');
  }
  const documentPath = join(root, 'state.json');
  const mutateAsync = createMutationAsync(documentPath);
  const repositories = createConnectionFileSystemRepositories({
    documentPath,
    mutateAsync,
    readDocumentAsync,
  });
  return {
    ...repositories,
    listConnectionsAsync: async (scope) =>
      (await readDocumentAsync(documentPath)).connections.filter(
        (connection) =>
          connection.tenantId === scope.tenantId &&
          connection.projectId === scope.projectId &&
          connection.environmentId === scope.environmentId &&
          connection.actorId === scope.actorId,
      ),
  };
}

/*** Serialize durable mutations within the explicitly supported adapter instance. */
function createMutationAsync(documentPath: string): ConnectionFileSystemMutationAsync {
  const mutations = createKeyedAsyncMutex<string>();
  return (operation) =>
    mutations.run('connection', async () => {
      const [next, value] = operation(await readDocumentAsync(documentPath));
      await writeJsonFileAtomic(documentPath, next);
      return value;
    });
}

/*** Read the sole atomic state document through a no-follow handle and validate it before use. */
async function readDocumentAsync(path: string): Promise<ConnectionFileSystemDocument> {
  try {
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      if (!(await handle.stat()).isFile())
        throw new Error('Connection storage state must be a regular file.');
      const value: unknown = JSON.parse(await handle.readFile('utf8'));
      if (!isDocument(value)) throw new Error('Connection storage document is invalid.');
      return value;
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (isMissingPathError(error))
      return { version: 1, attempts: [], connections: [], revocations: [] };
    throw error;
  }
}

/*** Check the atomic envelope before its records reach the credential-free host ports. */
function isDocument(value: unknown): value is ConnectionFileSystemDocument {
  return (
    isRecord(value) &&
    value.version === 1 &&
    Array.isArray(value.attempts) &&
    Array.isArray(value.connections) &&
    Array.isArray(value.revocations)
  );
}
