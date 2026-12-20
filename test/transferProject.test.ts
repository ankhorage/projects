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

type Asset = Readonly<{ path: string; storageId?: string }>;

const manifestWith = (...assets: readonly Asset[]): AppManifest => {
  const base = createManifest();
  return {
    ...base,
    media: {
      assets: Object.fromEntries(
        assets.map((asset, index) => [
          `asset-${index + 1}`,
          {
            id: `asset-${index + 1}`,
            kind: 'image',
            name: asset.path,
            source: {
              kind: 'storage',
              bucket: 'media',
              path: asset.path,
              ...(asset.storageId === undefined ? {} : { storageId: asset.storageId }),
            },
          },
        ]),
      ),
    },
  };
};

function createFixture() {
  const uploads: StorageUploadInput[] = [];
  const stored = new Map<string, Uint8Array>();
  const assetAuthorizations: Array<{
    asset: { bucket: string; path: string; storageId?: string };
    projectId: string;
    side: 'source' | 'destination';
  }> = [];
  const local = createProjectRepositoryDb({ db: createMemoryDbAdapter(), tenantId: 'local' });
  const cloud = createProjectRepositoryDb({ db: createMemoryDbAdapter(), tenantId: 'acme' });
  const transfer = (
    from: ProjectRepository,
    to: ProjectRepository,
    id: string,
    authorized = true,
    assetAuthorized = true,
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
      authorizeAssetAsync: async (request) => {
        assetAuthorizations.push(request);
        return assetAuthorized;
      },
    });
  return { local, cloud, transfer, uploads, stored, assetAuthorizations };
}

describe('transferProjectAsync', () => {
  test('collects unique stable asset references across revisions', async () => {
    const { local } = createFixture();
    const { id } = await projects.create(local, {
      name: 'Alpha',
      template: { category: 'books_reading', slug: 'reader' },
    });
    await projects.save(local, {
      id,
      manifest: manifestWith({ path: 'a.png' }),
      expectedRevisionId: null,
    });
    await projects.save(local, {
      id,
      manifest: manifestWith({ path: 'a.png' }, { path: 'b.png' }),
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
    await projects.save(local, {
      id,
      manifest: manifestWith(
        { path: 'a.png', storageId: 'one' },
        { path: 'a.png', storageId: 'two' },
      ),
      expectedRevisionId: null,
    });
    expect(collectProjectAssetReferences((await projects.read(local, id))!)).toEqual([
      { bucket: 'media', path: 'a.png', storageId: 'one' },
      { bucket: 'media', path: 'a.png', storageId: 'two' },
    ]);
  });

  test('moves a project with its revisions and assets in both directions', async () => {
    const { local, cloud, transfer, uploads } = createFixture();
    const { id } = await projects.create(local, {
      name: 'Alpha',
      template: { category: 'books_reading', slug: 'reader' },
    });
    await projects.save(local, {
      id,
      manifest: manifestWith({ path: 'a.png' }),
      expectedRevisionId: null,
    });

    const toCloud = await transfer(local, cloud, id);
    expect(toCloud.outcome).toBe('created');
    expect(await cloud.readAsync(id)).toEqual(await local.readAsync(id));
    expect(uploads).toHaveLength(1);
    expect(uploads[0]).toMatchObject({ bucket: 'media', path: 'a.png', upsert: false });
    expect(new TextDecoder().decode(uploads[0]?.body)).toBe('bytes:default:media/a.png');

    await projects.save(cloud, {
      id,
      manifest: manifestWith({ path: 'a.png' }, { path: 'b.png' }),
      expectedRevisionId: 'revision-1',
    });
    const toLocal = await transfer(cloud, local, id);
    expect(toLocal.outcome).toBe('fast-forwarded');
    expect(await local.readAsync(id)).toEqual(await cloud.readAsync(id));
    expect((await transfer(cloud, local, id)).outcome).toBe('unchanged');
  });

  test('refuses diverged or unrelated destinations without overwriting', async () => {
    const { local, cloud, transfer } = createFixture();
    const { id } = await projects.create(
      local,
      { name: 'Alpha' },
      new Date('2026-11-14T10:00:00.000Z'),
    );
    await transfer(local, cloud, id);
    await projects.save(local, {
      id,
      manifest: manifestWith({ path: 'a.png' }),
      expectedRevisionId: null,
    });
    await projects.save(cloud, {
      id,
      manifest: manifestWith({ path: 'b.png' }),
      expectedRevisionId: null,
    });
    const before = await cloud.readAsync(id);

    await expect(transfer(local, cloud, id)).rejects.toThrow('conflict');
    expect(await cloud.readAsync(id)).toEqual(before);

    const other = createProjectRepositoryDb({ db: createMemoryDbAdapter(), tenantId: 'acme' });
    await projects.create(other, { name: 'Alpha' }, new Date('2026-11-14T11:00:00.000Z'));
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

  test('requires caller-scoped authorization for every canonical media asset', async () => {
    const { local, cloud, transfer, uploads, assetAuthorizations } = createFixture();
    const { id } = await projects.create(local, { name: 'Alpha' });
    await projects.save(local, {
      id,
      manifest: manifestWith(
        { path: 'shared.png', storageId: 'local-media' },
        { path: 'shared.png', storageId: 'cloud-media' },
      ),
      expectedRevisionId: null,
    });

    await transfer(local, cloud, id);

    expect(
      assetAuthorizations.toSorted((left, right) => left.side.localeCompare(right.side)),
    ).toEqual([
      {
        asset: { bucket: 'media', path: 'shared.png', storageId: 'local-media' },
        projectId: id,
        side: 'destination',
      },
      {
        asset: { bucket: 'media', path: 'shared.png', storageId: 'cloud-media' },
        projectId: id,
        side: 'destination',
      },
      {
        asset: { bucket: 'media', path: 'shared.png', storageId: 'local-media' },
        projectId: id,
        side: 'source',
      },
      {
        asset: { bucket: 'media', path: 'shared.png', storageId: 'cloud-media' },
        projectId: id,
        side: 'source',
      },
    ]);
    expect(uploads.map(({ storageId }) => storageId)).toEqual(['local-media', 'cloud-media']);
  });

  test('rejects pre-existing canonical media with conflicting bytes without overwriting it', async () => {
    const { local, cloud, transfer, stored, uploads } = createFixture();
    const { id } = await projects.create(local, { name: 'Alpha' });
    await projects.save(local, {
      id,
      manifest: manifestWith({ path: 'conflict.png', storageId: 'media' }),
      expectedRevisionId: null,
    });
    const key = 'media\u0000media\u0000conflict.png';
    stored.set(key, new TextEncoder().encode('different bytes'));

    await expect(transfer(local, cloud, id)).rejects.toThrow('conflicts with destination bytes');
    expect(uploads).toEqual([]);
    expect(new TextDecoder().decode(stored.get(key))).toBe('different bytes');
    expect(await cloud.readAsync(id)).toBeNull();
  });

  test('rejects an unauthorized canonical media asset before reading or writing it', async () => {
    const { local, cloud, transfer, uploads } = createFixture();
    const { id } = await projects.create(local, { name: 'Alpha' });
    await projects.save(local, {
      id,
      manifest: manifestWith({ path: 'private.png', storageId: 'private-media' }),
      expectedRevisionId: null,
    });

    await expect(transfer(local, cloud, id, true, false)).rejects.toThrow('not authorized');
    expect(uploads).toEqual([]);
    expect(await cloud.readAsync(id)).toBeNull();
  });

  test('fast-forwards an empty copied project to its first saved revision', async () => {
    const { local, cloud, transfer } = createFixture();
    const { id } = await projects.create(local, { name: 'Alpha' });
    await transfer(local, cloud, id);
    await projects.save(local, {
      id,
      manifest: manifestWith({ path: 'first.png' }),
      expectedRevisionId: null,
    });

    expect((await transfer(local, cloud, id)).outcome).toBe('fast-forwarded');
    expect(await cloud.readAsync(id)).toEqual(await local.readAsync(id));
  });

  test('refuses a destination with revision history but no draft', async () => {
    const { local, cloud, transfer } = createFixture();
    const { id } = await projects.create(local, { name: 'Alpha' });
    await projects.save(local, {
      id,
      manifest: manifestWith({ path: 'first.png' }),
      expectedRevisionId: null,
    });
    await transfer(local, cloud, id);
    await projects.save(local, {
      id,
      manifest: manifestWith({ path: 'second.png' }),
      expectedRevisionId: 'revision-1',
    });
    const malformedDestination: ProjectRepository = {
      ...cloud,
      readAsync: async (projectId) => {
        const project = await cloud.readAsync(projectId);
        return project === null
          ? null
          : { ...project, manifest: { ...project.manifest, draft: null } };
      },
    };

    await expect(transfer(local, malformedDestination, id)).rejects.toThrow('conflict');
    expect(await cloud.readAsync(id)).not.toEqual(await local.readAsync(id));
  });

  test('treats equivalent persisted manifest objects with different key order as unchanged', async () => {
    const { local, cloud, transfer } = createFixture();
    const { id } = await projects.create(local, { name: 'Alpha' });
    await projects.save(local, {
      id,
      manifest: manifestWith({ path: 'ordered.png', storageId: 'media' }),
      expectedRevisionId: null,
    });
    await transfer(local, cloud, id);
    await cloud.updateAsync(id, (project) => reorderObjectKeys(project));

    expect((await transfer(local, cloud, id)).outcome).toBe('unchanged');
  });

  test('reuses equal bytes after a failed project write so transfer can be retried safely', async () => {
    const { local, cloud, transfer, uploads } = createFixture();
    const { id } = await projects.create(local, { name: 'Alpha' });
    await projects.save(local, {
      id,
      manifest: manifestWith({ path: 'retry.png' }),
      expectedRevisionId: null,
    });
    let failCreate = true;
    const interruptedDestination: ProjectRepository = {
      ...cloud,
      createAsync: async (project) => {
        if (failCreate) {
          failCreate = false;
          throw new Error('interrupted after asset copy');
        }
        await cloud.createAsync(project);
      },
    };

    await expect(transfer(local, interruptedDestination, id)).rejects.toThrow('interrupted');
    expect((await transfer(local, interruptedDestination, id)).outcome).toBe('created');
    expect(uploads).toHaveLength(1);
  });

  test('does not persist the project when an asset cannot be copied', async () => {
    const { local, cloud } = createFixture();
    const { id } = await projects.create(local, { name: 'Alpha' });
    await projects.save(local, {
      id,
      manifest: manifestWith({ path: 'a.png' }),
      expectedRevisionId: null,
    });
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
        authorizeAssetAsync: async () => true,
      }),
    ).rejects.toThrow('cannot be read');
    expect(await cloud.readAsync(id)).toBeNull();
  });

  test('reports a missing source project', async () => {
    const { local, cloud, transfer } = createFixture();
    await expect(transfer(local, cloud, 'missing')).rejects.toThrow('was not found');
  });
});

function reorderObjectKeys<T>(value: T): T {
  if (Array.isArray(value)) return value.map(reorderObjectKeys) as T;
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .reverse()
      .map(([key, nested]) => [key, reorderObjectKeys(nested)]),
  ) as T;
}
