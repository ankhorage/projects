import { describe, expect, test } from 'bun:test';
import type { AppManifest } from '@ankhorage/contracts';
import type { DbAdapter, DbDeleteInput, DbUpdateInput } from '@ankhorage/contracts/db';

import { createProjectRepositoryDb, projects } from '../src/index.js';
import { createManifest } from './support/createManifest.js';
import { createMemoryDbAdapter } from './support/createMemoryDbAdapter.js';

const manifest = (name: string): AppManifest => {
  const base = createManifest();
  return { ...base, metadata: { ...base.metadata, name } };
};

describe('createProjectRepositoryDb', () => {
  test('runs the project lifecycle through the repository port', async () => {
    const repository = createProjectRepositoryDb({ db: createMemoryDbAdapter(), tenantId: 'acme' });
    const created = await projects.create(repository, { name: 'Alpha App' });
    expect(await projects.read(repository, created.id)).toEqual(created);
    expect((await projects.list(repository)).map((project) => project.id)).toEqual([created.id]);

    const renamed = await projects.update(repository, { id: created.id, name: 'Alpha Two' });
    expect(renamed?.name).toBe('Alpha Two');

    const saved = await projects.save(repository, {
      id: created.id,
      manifest: manifest('Alpha'),
      expectedRevisionId: null,
    });
    expect(saved?.manifest.revisions).toHaveLength(1);
    const reloaded = await projects.reload(repository, { id: created.id });
    expect(reloaded?.draft?.revisionId).toBe('revision-1');
    expect(
      (await projects.revision(repository, { id: created.id, revisionId: 'revision-1' }))?.id,
    ).toBe('revision-1');

    expect((await projects.delete(repository, created.id))?.id).toBe(created.id);
    expect(await projects.read(repository, created.id)).toBeNull();
  });

  test('rejects stale draft revisions and duplicate identities', async () => {
    const repository = createProjectRepositoryDb({ db: createMemoryDbAdapter(), tenantId: 'acme' });
    const { id } = await projects.create(repository, { name: 'Alpha' });
    await projects.save(repository, { id, manifest: manifest('A'), expectedRevisionId: null });

    await expect(
      projects.save(repository, { id, manifest: manifest('B'), expectedRevisionId: null }),
    ).rejects.toThrow('revision conflict');
    await expect(projects.create(repository, { name: 'Alpha' })).rejects.toThrow('already exists');
    expect((await projects.read(repository, id))?.manifest.revisions).toHaveLength(1);
  });

  test('serializes concurrent writers so no revision is lost', async () => {
    const repository = createProjectRepositoryDb({ db: createMemoryDbAdapter(), tenantId: 'acme' });
    const { id } = await projects.create(repository, { name: 'Alpha' });
    const results = await Promise.allSettled([
      projects.save(repository, { id, manifest: manifest('A'), expectedRevisionId: null }),
      projects.save(repository, { id, manifest: manifest('B'), expectedRevisionId: null }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect((await projects.read(repository, id))?.manifest.revisions).toHaveLength(1);
  });

  test('rejects an update that races with delete and recreate of the same identity', async () => {
    const base = createMemoryDbAdapter();
    let replaced = false;
    const db: DbAdapter = {
      ...base,
      update: async <TRecord extends object>(input: DbUpdateInput<TRecord>) => {
        if (!replaced && input.filters.some((filter) => filter.field === 'incarnation')) {
          replaced = true;
          const id = input.filters.find((filter) => filter.field === 'id')?.value as string;
          const found = await base.findById<Record<string, unknown>>({ table: input.table, id });
          if (found.ok && found.data !== null) {
            await base.delete({
              table: input.table,
              filters: [{ field: 'id', operator: 'eq', value: id }],
            });
            await base.insert({
              table: input.table,
              values: { ...found.data, incarnation: 'replacement', version: 1 },
            });
          }
        }
        return base.update<TRecord>(input);
      },
    };
    const repository = createProjectRepositoryDb({ db, tenantId: 'acme' });
    const { id } = await projects.create(repository, { name: 'Alpha' });

    await expect(projects.update(repository, { id, name: 'Stale write' })).rejects.toThrow(
      'recreated during update',
    );
    expect((await projects.read(repository, id))?.name).toBe('Alpha');
  });

  test('rejects a delete that races with delete and recreate of the same identity', async () => {
    const base = createMemoryDbAdapter();
    let replaced = false;
    const db: DbAdapter = {
      ...base,
      delete: async <TRecord extends object>(input: DbDeleteInput) => {
        if (!replaced && input.filters.some((filter) => filter.field === 'incarnation')) {
          replaced = true;
          const id = input.filters.find((filter) => filter.field === 'id')?.value as string;
          const found = await base.findById<Record<string, unknown>>({ table: input.table, id });
          if (found.ok && found.data !== null) {
            await base.delete({
              table: input.table,
              filters: [{ field: 'id', operator: 'eq', value: id }],
            });
            await base.insert({
              table: input.table,
              values: { ...found.data, incarnation: 'replacement', version: 1 },
            });
          }
        }
        return base.delete<TRecord>(input);
      },
    };
    const repository = createProjectRepositoryDb({ db, tenantId: 'acme' });
    const { id } = await projects.create(repository, { name: 'Alpha' });

    await expect(projects.delete(repository, id)).rejects.toThrow('busy');
    expect((await projects.read(repository, id))?.name).toBe('Alpha');
  });

  test('isolates tenants sharing one database', async () => {
    const db = createMemoryDbAdapter();
    const acme = createProjectRepositoryDb({ db, tenantId: 'acme' });
    const globex = createProjectRepositoryDb({ db, tenantId: 'globex' });
    const { id } = await projects.create(acme, { name: 'Shared Name' });

    expect(await projects.read(globex, id)).toBeNull();
    expect(await projects.list(globex)).toEqual([]);
    expect(await projects.update(globex, { id, name: 'Hijack' })).toBeNull();
    expect(await projects.delete(globex, id)).toBeNull();
    await projects.create(globex, { name: 'Shared Name' });
    expect((await projects.read(acme, id))?.name).toBe('Shared Name');
  });

  test('rejects invalid tenants, identities and corrupted records', async () => {
    const db = createMemoryDbAdapter();
    expect(() => createProjectRepositoryDb({ db, tenantId: 'a:b' })).toThrow('tenant');
    const repository = createProjectRepositoryDb({ db, tenantId: 'acme' });
    await expect(repository.readAsync('../escape')).rejects.toThrow('identity is invalid');
    const { id } = await projects.create(repository, { name: 'Alpha' });
    await db.update({
      table: 'projects',
      filters: [{ field: 'id', operator: 'eq', value: `acme:${id}` }],
      values: { project: { id } },
    });
    await expect(repository.readAsync(id)).rejects.toThrow('record is invalid');
  });

  test('pages through every project of a tenant', async () => {
    const repository = createProjectRepositoryDb({ db: createMemoryDbAdapter(), tenantId: 'acme' });
    await Promise.all(
      Array.from({ length: 205 }, async (_, index) =>
        projects.create(repository, { name: `Project ${String(index)}` }),
      ),
    );
    expect(await projects.list(repository)).toHaveLength(205);
  });
});
