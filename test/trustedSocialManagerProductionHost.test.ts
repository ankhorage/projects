import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { composeAuthorizedApiRuntime } from '@ankhorage/api';
import type { AuthorizedTargetDescriptor, ManagedConnection } from '@ankhorage/connection';
import type { InternalRestApiDefinition } from '@ankhorage/contracts/data';
import { FileFlowPersistenceAdapter, FileFlowRuntimeStore } from '@ankhorage/flow';
import type { SocialProviderCapability } from '@ankhorage/social';
import { expect, test } from 'bun:test';

import {
  createTrustedSocialManagerFileSystemPersistenceAsync,
  createTrustedSocialManagerProductionHost,
} from '../src/index.js';

const caller = {
  tenantId: 'tenant',
  projectId: 'project',
  environmentId: 'production',
  actorId: 'actor',
};
const target: AuthorizedTargetDescriptor = {
  ...caller,
  provider: 'linkedin',
  connectionId: 'connection',
  accountId: 'urn:li:person:actor',
  targetId: 'urn:li:person:actor',
  connectionStatus: 'connected',
  roles: [],
  scopes: ['w_member_social'],
  capabilities: [{ operation: 'publish', status: 'confirmed' }],
};
const connection: ManagedConnection = {
  ...target,
  provider: 'linkedin',
  authorizationId: 'authorization',
  authorizationRef: 'secret-ref',
  grantedScopes: ['w_member_social'],
  status: 'connected',
  revision: '1',
  targets: [target],
};
const capability: SocialProviderCapability = {
  provider: 'linkedin',
  accountType: 'member',
  destinationType: 'member',
  enabled: true,
  publishingAllowed: true,
  actions: [{ kind: 'publish', requiredScopes: ['w_member_social'] }],
  contentTypes: ['text'],
  media: [],
};

test('production host resolves only a current caller-owned provider destination', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'social-production-'));
  try {
    const persistence = await createTrustedSocialManagerFileSystemPersistenceAsync(directory);
    await persistence.connection.delegatedAuthorizationRepository.saveConnectionAsync(
      connection,
      null,
    );
    const draft = await persistence.drafts.createAsync(caller, {
      title: 'Post',
      text: 'Hello',
      mediaIds: [],
      destinations: [
        {
          connectionId: connection.connectionId,
          targetId: target.targetId,
          text: 'Hello',
          mediaIds: [],
        },
      ],
    });
    const seen: string[] = [];
    const oauth: string[] = [];
    let currentTarget = target;
    const host = createTrustedSocialManagerProductionHost({
      appId: 'social-manager',
      scope: caller,
      persistence,
      definition: definition(),
      authenticateCallerAsync: async () => caller,
      authorizeCallerAsync: async () => true,
      connection: {
        now: () => new Date().toISOString(),
        authorization: {
          startAsync: (attempt) => {
            oauth.push(attempt.provider);
            return Promise.resolve({
              attemptId: attempt.attemptId,
              authorizationUrl: 'https://linkedin.example/authorize',
              expiresAt: attempt.expiresAt,
            });
          },
          completeAsync: (attempt, callback) => {
            oauth.push(callback.payload);
            return Promise.resolve({
              ...attempt,
              authorizationId: 'new-authorization',
              authorizationRef: 'new-secret-ref',
              accountId: target.accountId,
              grantedScopes: ['w_member_social'],
              targets: [],
              authorizationRevision: '1',
            });
          },
          cancelAsync: () => Promise.resolve(),
          refreshAsync: () => Promise.resolve({ kind: 'reconnect-required' }),
        },
        healthAsync: () => Promise.reject(new Error('Unexpected health read')),
        revocation: {
          provider: {
            findVerifiedEvidenceAsync: () => Promise.resolve(null),
            revokeAsync: () => Promise.resolve({ kind: 'ambiguous' }),
          },
          credentials: { removeExactCredentialAsync: () => Promise.resolve('not-found') },
        },
      },
      targetDiscovery: {
        discoverAuthorizedTargetsAsync: () => Promise.resolve([currentTarget]),
        resolveAuthorizedTargetAsync: () => Promise.resolve(currentTarget),
      },
      resolveProviderAsync: async (owned) => {
        seen.push(owned.authorizationRef);
        return {
          target: {
            provider: 'linkedin',
            accountId: target.accountId,
            destinationId: target.targetId,
            accountType: 'member',
            destinationType: 'member',
          },
          provider: {
            provider: 'linkedin',
            getCapabilityAsync: () => Promise.resolve(capability),
            executeAsync: () => Promise.reject(new Error('Unexpected publish')),
            reconcileAsync: () => Promise.reject(new Error('Unexpected reconciliation')),
          },
          analytics: {
            getCapabilitiesAsync: () => Promise.resolve([]),
            retrieveAsync: () => Promise.resolve([]),
          },
        };
      },
      publication: {
        flow: {
          store: FileFlowRuntimeStore(join(directory, 'runtime.json')),
          persistence: FileFlowPersistenceAdapter(join(directory, 'worker.json')),
          security: {
            authorizeAsync: () => Promise.reject(new Error('Unexpected execution')),
            createSecretAsync: () => Promise.reject(new Error('Unexpected secret write')),
            getSecretMetadataAsync: () => Promise.reject(new Error('Unexpected secret read')),
            revokeSecretAsync: () => Promise.reject(new Error('Unexpected secret revocation')),
          },
        },
      },
    });
    const dispatch = composeAuthorizedApiRuntime(host.composition).dispatchAsync;
    const request = {
      operationId: 'projects.social.capabilities.read',
      method: 'GET' as const,
      params: {},
      headers: {},
      body: undefined,
      query: { draftId: draft.id, revision: '1', destinationIndex: '0' },
    };
    expect((await dispatch(request)).body).toEqual(capability);
    expect(seen).toEqual(['secret-ref']);
    currentTarget = { ...target, actorId: 'different-actor' };
    expect((await dispatch(request)).status).toBe(404);
    expect(seen).toEqual(['secret-ref']);
    const started = await dispatch({
      operationId: 'projects.social.connections.connect',
      method: 'POST',
      params: {},
      headers: {},
      query: {},
      body: { provider: 'linkedin', requestedScopes: ['w_member_social'] },
    });
    expect(started.status).toBe(201);
    const challenge = started.body as { attemptId: string };
    const completed = await dispatch({
      operationId: 'projects.social.connections.complete',
      method: 'POST',
      params: {},
      headers: {},
      query: {},
      body: { attemptId: challenge.attemptId, payload: 'verified-code' },
    });
    expect(completed.status).toBe(200);
    expect(oauth).toEqual(['linkedin', 'verified-code']);
    const saved = await persistence.connection.delegatedAuthorizationRepository.loadConnectionAsync(
      (completed.body as { connection: { connectionId: string } }).connection.connectionId,
    );
    expect(saved).toMatchObject({
      authorizationRef: 'new-secret-ref',
      authorizationProvenance: 'provider',
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

/*** Declare the provider capability and Connection lifecycle exercised by the production composition. */
function definition(): InternalRestApiDefinition {
  const operations = [
    { id: 'projects.social.capabilities.read', intent: 'read', method: 'GET' },
    { id: 'projects.social.connections.connect', intent: 'create', method: 'POST' },
    { id: 'projects.social.connections.complete', intent: 'create', method: 'POST' },
  ] as const;
  return {
    id: 'social-manager-host',
    origin: 'internal',
    protocol: 'rest',
    basePath: '/internal',
    endpoints: Object.fromEntries(
      operations.map(({ id, intent, method }) => [
        id,
        { id, kind: 'http', operations: { [id]: { id, protocol: 'http', intent, method } } },
      ]),
    ),
    handlers: Object.fromEntries(
      operations.map(({ id }) => [id, { operationId: id, capability: id }]),
    ),
  };
}
