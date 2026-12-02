import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { SocialActionCommand } from '@ankhorage/social';
import { expect, test } from 'bun:test';

import { createSocialOperationStoresAsync } from '../src/features/trusted-social-manager-host/adapters/createSocialOperationStoresAsync.js';

const command: SocialActionCommand = {
  operationKey: 'operation',
  tenantId: 'tenant',
  actorId: 'actor',
  target: {
    provider: 'facebook',
    accountId: 'account',
    accountType: 'page',
    destinationId: 'destination',
    destinationType: 'page',
  },
  action: { kind: 'publish', text: 'hello' },
};

/*** Creates a temporary private local store root for one isolated persistence assertion. */
async function withStoreAsync(callback: (directory: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), 'social-operation-store-'));
  try {
    await callback(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test('restores complete provider operation stages after adapter restart', async () => {
  await withStoreAsync(async (directory) => {
    const first = await createSocialOperationStoresAsync(directory);
    await first.instagramProfessional.saveAsync({
      state: 'creating-children',
      command,
      authorizationRef: 'authorization',
      childContainerIds: ['child-1', 'child-2'],
    });
    await first.linkedin.saveAsync({
      state: 'started',
      command,
      authorizationRef: 'authorization',
    });
    await first.pinterest.saveAsync({
      state: 'started',
      command,
      authorizationRef: 'authorization',
    });

    const restarted = await createSocialOperationStoresAsync(directory);
    expect(await restarted.instagramProfessional.getAsync(command)).toEqual({
      state: 'creating-children',
      command,
      authorizationRef: 'authorization',
      childContainerIds: ['child-1', 'child-2'],
    });
    expect((await restarted.linkedin.getAsync(command))?.state).toBe('started');
    expect((await restarted.pinterest.getAsync(command))?.state).toBe('started');
  });
});

test('atomically claims LinkedIn and Pinterest records while allowing known rejected retries', async () => {
  await withStoreAsync(async (directory) => {
    const stores = await createSocialOperationStoresAsync(directory);
    const claims = await Promise.all([
      stores.linkedin.claimAsync({ state: 'started', command, authorizationRef: 'authorization' }),
      stores.linkedin.claimAsync({ state: 'started', command, authorizationRef: 'authorization' }),
    ]);
    expect(claims.filter((claim) => claim.state === 'claimed')).toHaveLength(1);
    expect(claims.filter((claim) => claim.state === 'existing')).toHaveLength(1);
    await stores.pinterest.saveAsync({
      state: 'rejected',
      command,
      authorizationRef: 'authorization',
    });
    expect(
      await stores.pinterest.claimAsync({
        state: 'started',
        command,
        authorizationRef: 'authorization',
      }),
    ).toEqual({ state: 'claimed' });
  });
});

test('blocks competing Facebook started writes before a duplicate external effect can begin', async () => {
  await withStoreAsync(async (directory) => {
    const stores = await createSocialOperationStoresAsync(directory);
    const attempts = await Promise.allSettled([
      stores.facebookPages.saveAsync({
        state: 'started',
        command,
        authorizationRef: 'authorization',
      }),
      stores.facebookPages.saveAsync({
        state: 'started',
        command,
        authorizationRef: 'authorization',
      }),
    ]);
    expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(1);
    expect((await stores.facebookPages.getAsync(command))?.state).toBe('started');
  });
});

test('isolates matching operation keys by the complete target identity', async () => {
  await withStoreAsync(async (directory) => {
    const stores = await createSocialOperationStoresAsync(directory);
    const otherCommand = { ...command, target: { ...command.target, destinationId: 'other' } };
    await stores.linkedin.claimAsync({
      state: 'started',
      command,
      authorizationRef: 'authorization',
    });
    expect(await stores.linkedin.getAsync(otherCommand)).toBeNull();
    expect(
      await stores.linkedin.claimAsync({
        state: 'started',
        command: otherCommand,
        authorizationRef: 'authorization',
      }),
    ).toEqual({ state: 'claimed' });
  });
});
