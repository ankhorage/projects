import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { composeAuthorizedApiRuntime } from '@ankhorage/api';
import type { InternalRestApiDefinition } from '@ankhorage/contracts/data';
import { FileFlowPersistenceAdapter, FileFlowRuntimeStore } from '@ankhorage/flow';
import { expect, test } from 'bun:test';

import {
  createTrustedSocialManagerFileSystemPersistenceAsync,
  createTrustedSocialManagerProductionHost,
} from '../src/index.js';

const caller = {
  tenantId: 'tenant',
  projectId: 'project',
  environmentId: 'local',
  actorId: 'actor',
};

test('unconfigured provider registers all connection operations without exposing or creating connections', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'social-unavailable-'));
  try {
    const persistence = await createTrustedSocialManagerFileSystemPersistenceAsync(directory);
    await persistence.connection.delegatedAuthorizationRepository.saveConnectionAsync(
      {
        ...caller,
        provider: 'linkedin',
        connectionId: 'owned',
        accountId: 'account',
        authorizationId: 'authorization',
        authorizationRef: 'secret-ref',
        grantedScopes: ['w_member_social'],
        status: 'connected',
        revision: '1',
        targets: [],
      },
      null,
    );
    const operations = [
      ['list', 'read', 'GET'],
      ['connect', 'create', 'POST'],
      ['complete', 'create', 'POST'],
      ['cancel', 'delete', 'DELETE'],
      ['reconnect', 'create', 'POST'],
      ['refresh', 'create', 'POST'],
      ['health', 'read', 'GET'],
      ['destinations.list', 'read', 'GET'],
      ['disconnect', 'delete', 'DELETE'],
      ['revocation.reconcile', 'create', 'POST'],
    ] as const;
    const definition: InternalRestApiDefinition = {
      id: 'social-manager-host',
      origin: 'internal',
      protocol: 'rest',
      basePath: '/internal',
      endpoints: Object.fromEntries(
        operations.map(([name, intent, method]) => {
          const id = `projects.social.connections.${name}` as const;
          return [
            id,
            { id, kind: 'http', operations: { [id]: { id, protocol: 'http', intent, method } } },
          ];
        }),
      ),
      handlers: Object.fromEntries(
        operations.map(([name]) => {
          const id = `projects.social.connections.${name}` as const;
          return [id, { operationId: id, capability: id }];
        }),
      ),
    };
    const grants = new Set(operations.map(([name]) => `projects.social.connections.${name}`));
    const host = createTrustedSocialManagerProductionHost({
      appId: 'social-manager',
      definition,
      persistence,
      scope: caller,
      authenticateCallerAsync: async () => caller,
      authorizeCallerAsync: async ({ operationId }) => grants.has(operationId),
      targetDiscovery: {
        discoverAuthorizedTargetsAsync: async () => {
          throw new Error('unavailable');
        },
        resolveAuthorizedTargetAsync: async () => {
          throw new Error('unavailable');
        },
      },
      resolveProviderAsync: async () => undefined,
      publication: {
        flow: {
          store: FileFlowRuntimeStore(join(directory, 'runtime.json')),
          persistence: FileFlowPersistenceAdapter(join(directory, 'worker.json')),
          security: {
            authorizeAsync: async () => {
              throw new Error('unavailable');
            },
            createSecretAsync: async () => {
              throw new Error('unavailable');
            },
            getSecretMetadataAsync: async () => {
              throw new Error('unavailable');
            },
            revokeSecretAsync: async () => {
              throw new Error('unavailable');
            },
          },
        },
      },
    });
    const dispatch = composeAuthorizedApiRuntime(host.composition).dispatchAsync;
    for (const [name, , method] of operations) {
      const response = await dispatch({
        operationId: `projects.social.connections.${name}`,
        method,
        params: { attemptId: 'attempt', connectionId: 'connection' },
        headers: {},
        query: {},
        body: { provider: 'linkedin', requestedScopes: ['w_member_social'] },
      });
      if (name === 'list')
        expect(response).toMatchObject({ status: 200, body: [{ connectionId: 'owned' }] });
      else
        expect(response).toMatchObject({
          status: 502,
          body: { error: { code: 'connection_unavailable' } },
        });
    }
    expect(await persistence.connection.listConnectionsAsync(caller)).toHaveLength(1);
    expect(
      await persistence.connection.listConnectionsAsync({ ...caller, actorId: 'other' }),
    ).toEqual([]);
    expect(
      await persistence.connection.delegatedAuthorizationRepository.loadAttemptAsync('attempt'),
    ).toBeNull();
    grants.delete('projects.social.connections.list');
    expect(
      (
        await dispatch({
          operationId: 'projects.social.connections.list',
          method: 'GET',
          params: {},
          headers: {},
          query: {},
          body: undefined,
        })
      ).status,
    ).toBe(403);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
