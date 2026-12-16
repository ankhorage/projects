import { describe, expect, test } from 'bun:test';
import type { AppManifest } from '@ankhorage/contracts';
import type { StorageUploadInput } from '@ankhorage/contracts/storage';

import {
  createProjectRepositoryDb,
  type ProjectRepository,
  projects,
  transferProjectAsync,
} from '../src/index.js';
import { collectProjectAssetReferences } from '../src/features/projects/domain/collectProjectAssetReferences.js';
import { createManifest } from './support/createManifest.js';
import { createMemoryDbAdapter } from './support/createMemoryDbAdapter.js';

const manifestWith = (...paths: string[]): AppManifest => {
  const base = createManifest();
  return {
    ...base,
    settings: {
      ...base.settings,
      assets: paths.map((path) => ({ kind: 'storage', bucket: 'media', path })),
    },
  } as AppManifest;
};

function createFixture() {
  const uploads: StorageUploadInput[] = [];
  const stored = new Map<string, Uint8Array>();
  const local = createProjectRepositoryDb({ db: createMemoryDbAdapter(), tenantId: 'local' });
  const cloud = createProjectRepositoryDb({ db: createMemoryDbAdapter(), tenantId: 'acme' });
  const transfer = (
    from: ProjectRepository,
    to: ProjectRepository,
    id: string,
    authorized = true,
  ) =>
    transferProjectAsync({
      id,
      source: {
        repository: from,
        assets: {
          read: async ({ bucket, path, storageId }) => ({
            ok: true,
            data: {
              body: new TextEncoder().encode(`bytes:${storageId ?? 'default'}:${bucket}/${path}`),
              bucket,
              path,
              sizeBytes: new TextEncoder().encode(
                `bytes:${storageId ?? 'default'}:${bucket}/${path}`,
              ).length,
              ...(storageId === undefined ? {} : { storageId }),
            },
          }),
        },
      },
      destination: {
        repository: to,
        assets: {
          read: async ({ bucket, path, storageId }) => {
            const key = `${storageId ?? ''}\u0000${bucket}\u0000${path}`;
            const body = stored.get(key);
            return body === undefined
              ? { ok: false as const, error: { code: 'not_found', message: 'missing' } }
              : { ok: true as const, data: { body, bucket, path, sizeBytes: body.length } };
          },
          upload: async (input) => {
            const key = `${input.storageId ?? ''}\u0000${input.bucket}\u0000${input.path}`;
            if (stored.has(key)) {
              return { ok: false as const, error: { code: 'conflict', message: 'exists' } };
            }
            stored.set(key, input.body);
            uploads.push(input);
            return { ok: true, data: { asset: { bucket: input.bucket, path: input.path } } };
          },
        },
      },
      authorizeAsync: async () => authorized,
    });
  return { local, cloud, transfer, uploads };
}

describe('transferProjectAsync', () => {
  test('collects unique stable asset references across revisions', async () => {
    const { local } = createFixture();
    const { id } = await projects.create(local, { name: 'Alpha' });
    await projects.save(local, { id, manifest: manifestWith('a.png'), expectedRevisionId: null });
    await projects.save(local, {
      id,
      manifest: manifestWith('a.png', 'b.png'),
      expectedRevisionId: 'revision-1',
    });
    const project = await projects.read(local, id);
    expect(collectProjectAssetReferences(project!)).toEqual([
      { bucket: 'media', path: 'a.png' },
      { bucket: 'media', path: 'b.png' },
    ]);
  });

  test('keeps storage identities distinct when bucket and path match', async () => {
    const { local } = createFixture();
    const { id } = await projects.create(local, { name: 'Alpha' });
    const base = createManifest();
    await projects.save(local, {
      id,
      manifest: {
        ...base,
        settings: {
          ...base.settings,
          assets: [
            { kind: 'storage', bucket: 'media', path: 'a.png', storageId: 'one' },
            { kind: 'storage', bucket: 'media', path: 'a.png', storageId: 'two' },
          ],
        },
      } as AppManifest,
      expectedRevisionId: null,
    });
    expect(collectProjectAssetReferences((await projects.read(local, id))!)).toEqual([
      { bucket: 'media', path: 'a.png', storageId: 'one' },
      { bucket: 'media', path: 'a.png', storageId: 'two' },
    ]);
  });

  test('moves a project with its revisions and assets in both directions', async () => {
    const { local, cloud, transfer, uploads } = createFixture();
    const { id } = await projects.create(local, { name: 'Alpha' });
    await projects.save(local, { id, manifest: manifestWith('a.png'), expectedRevisionId: null });

    const toCloud = await transfer(local, cloud, id);
    expect(toCloud.outcome).toBe('created');
    expect(await cloud.readAsync(id)).toEqual(await local.readAsync(id));
    expect(uploads).toHaveLength(1);
    expect(uploads[0]).toMatchObject({ bucket: 'media', path: 'a.png', upsert: false });
    expect(new TextDecoder().decode(uploads[0]?.body)).toBe('bytes:default:media/a.png');

    await projects.save(cloud, {
      id,
      manifest: manifestWith('a.png', 'b.png'),
      expectedRevisionId: 'revision-1',
    });
    const toLocal = await transfer(cloud, local, id);
    expect(toLocal.outcome).toBe('fast-forwarded');
    expect(await local.readAsync(id)).toEqual(await cloud.readAsync(id));
    expect((await transfer(cloud, local, id)).outcome).toBe('unchanged');
  });

  test('refuses diverged or unrelated destinations without overwriting', async () => {
    const { local, cloud, transfer } = createFixture();
    const { id } = await projects.create(local, { name: 'Alpha' });
    await transfer(local, cloud, id);
    await projects.save(local, { id, manifest: manifestWith('a.png'), expectedRevisionId: null });
    await projects.save(cloud, { id, manifest: manifestWith('b.png'), expectedRevisionId: null });
    const before = await cloud.readAsync(id);

    await expect(transfer(local, cloud, id)).rejects.toThrow('conflict');
    expect(await cloud.readAsync(id)).toEqual(before);

    const other = createProjectRepositoryDb({ db: createMemoryDbAdapter(), tenantId: 'acme' });
    await projects.create(other, { name: 'Alpha' });
    await expect(transfer(local, other, id)).rejects.toThrow('conflict');
  });

  test('refuses independently renamed destinations regardless of timestamps', async () => {
    const { local, cloud, transfer } = createFixture();
    const { id } = await projects.create(local, { name: 'Alpha' });
    await transfer(local, cloud, id);
    await projects.update(local, { id, name: 'Source name' });
    await projects.update(cloud, { id, name: 'Destination name' });
    await expect(transfer(local, cloud, id)).rejects.toThrow('conflict');
  });

  test('requires authorization on both sides before any write', async () => {
    const { local, cloud, transfer, uploads } = createFixture();
    const { id } = await projects.create(local, { name: 'Alpha' });
    await expect(transfer(local, cloud, id, false)).rejects.toThrow('not authorized');
    expect(await cloud.readAsync(id)).toBeNull();
    expect(uploads).toEqual([]);
  });

  test('does not persist the project when an asset cannot be copied', async () => {
    const { local, cloud } = createFixture();
    const { id } = await projects.create(local, { name: 'Alpha' });
    await projects.save(local, { id, manifest: manifestWith('a.png'), expectedRevisionId: null });
    await expect(
      transferProjectAsync({
        id,
        source: {
          repository: local,
          assets: {
            read: async () => ({ ok: false, error: { code: 'not_found', message: 'gone' } }),
          },
        },
        destination: {
          repository: cloud,
          assets: {
            read: async () => ({ ok: false, error: { code: 'not_found', message: 'missing' } }),
            upload: async () => ({ ok: true, data: { asset: { bucket: 'm', path: 'p' } } }),
          },
        },
        authorizeAsync: async () => true,
      }),
    ).rejects.toThrow('cannot be read');
    expect(await cloud.readAsync(id)).toBeNull();
  });

  test('reports a missing source project', async () => {
    const { local, cloud, transfer } = createFixture();
    await expect(transfer(local, cloud, 'missing')).rejects.toThrow('was not found');
  });
});
