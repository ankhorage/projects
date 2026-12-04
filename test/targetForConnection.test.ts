import type { ManagedConnection } from '@ankhorage/connection';
import { expect, test } from 'bun:test';

import { targetForConnection } from '../src/features/trusted-social-manager-host/composition/targetForConnection.js';

/*** Preserve the published target vocabulary for every connected local provider fixture. */
test('maps each connected provider target to its exact published Social identity', () => {
  expect(
    fixtureConnections().map(([connection, targetId]) => targetForConnection(connection, targetId)),
  ).toEqual([
    {
      provider: 'facebook',
      accountId: 'local-account',
      accountType: 'page',
      destinationId: 'local-account',
      destinationType: 'page',
    },
    {
      provider: 'instagram',
      accountId: 'local-account',
      accountType: 'business',
      destinationId: 'local-account',
      destinationType: 'instagram-account',
    },
    {
      provider: 'linkedin',
      accountId: 'urn:li:person:local-social-manager',
      accountType: 'member',
      destinationId: 'urn:li:person:local-social-manager',
      destinationType: 'member',
    },
    {
      provider: 'pinterest',
      accountId: 'local-account',
      accountType: 'pinterest-user',
      destinationId: 'local-board',
      destinationType: 'board',
    },
  ]);
});

/*** Retain exact target and connected-status authorization checks before provider mapping. */
test('rejects a missing target and a disconnected connection', () => {
  const first = fixtureConnections()[0];
  if (first === undefined) throw new Error('Facebook fixture connection is unavailable.');
  const [connection] = first;
  expect(targetForConnection(connection, 'missing')).toBeUndefined();
  expect(
    targetForConnection({ ...connection, status: 'disconnected' }, 'local-account'),
  ).toBeUndefined();
});

/*** Create complete credential-free connection records that mirror local authorized targets. */
function fixtureConnections(): readonly [ManagedConnection, string][] {
  return [
    [fixtureConnection('facebook-login', 'local-account', 'local-account'), 'local-account'],
    [fixtureConnection('instagram-login', 'local-account', 'local-account'), 'local-account'],
    [
      fixtureConnection(
        'linkedin',
        'urn:li:person:local-social-manager',
        'urn:li:person:local-social-manager',
      ),
      'urn:li:person:local-social-manager',
    ],
    [fixtureConnection('pinterest', 'local-account', 'local-board'), 'local-board'],
  ];
}

/*** Construct one connection whose target remains owned by the authenticated connection record. */
function fixtureConnection(
  provider: ManagedConnection['provider'],
  accountId: string,
  targetId: string,
): ManagedConnection {
  return {
    tenantId: 'tenant',
    projectId: 'project',
    environmentId: 'local',
    actorId: 'actor',
    provider,
    connectionId: `connection:${provider}`,
    accountId,
    authorizationId: `authorization:${provider}`,
    authorizationRef: `reference:${provider}`,
    grantedScopes: [],
    status: 'connected',
    revision: 'revision',
    targets: [
      {
        tenantId: 'tenant',
        projectId: 'project',
        environmentId: 'local',
        actorId: 'actor',
        provider,
        connectionId: `connection:${provider}`,
        accountId,
        targetId,
        connectionStatus: 'connected',
        roles: [],
        scopes: [],
        capabilities: [],
      },
    ],
  };
}
