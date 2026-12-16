import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'bun:test';

import { createProjectRepositoryLocalAsync, projects } from '../src/index.js';

const MARKER = '.projects-db-fs-migrated-v1';
const SOURCE =
  '{"version":1,"project":{"id":"first-project","name":"First project","createdAt":"2026-11-14T10:00:00.000Z","updatedAt":"2026-11-14T10:30:00.000Z"}}';
const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { force: true, recursive: true })),
  );
});

async function createLegacyDirectoryAsync(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'projects-migration-'));
  directories.push(directory);
  await mkdir(join(directory, 'projects'));
  await writeFile(join(directory, 'projects', 'first-project.json'), SOURCE);
  return directory;
}

describe('legacy project migration marker', () => {
  test('publishes the complete marker, keeps the source, and leaves no temporary file', async () => {
    const directory = await createLegacyDirectoryAsync();
    await createProjectRepositoryLocalAsync({ directory });

    expect(await readFile(join(directory, 'projects', MARKER), 'utf8')).toBe('v1\n');
    expect(await readFile(join(directory, 'projects', 'first-project.json'), 'utf8')).toBe(SOURCE);
    expect((await readdir(join(directory, 'projects'))).sort()).toEqual([
      MARKER,
      'first-project.json',
    ]);
  });

  test('retries safely after an interrupted marker write left only a temporary file', async () => {
    const directory = await createLegacyDirectoryAsync();
    await writeFile(join(directory, 'projects', `${MARKER}.interrupted.tmp`), 'v');

    const repository = await createProjectRepositoryLocalAsync({ directory });

    expect((await projects.read(repository, 'first-project'))?.name).toBe('First project');
    expect(await readFile(join(directory, 'projects', MARKER), 'utf8')).toBe('v1\n');
  });

  test('accepts a valid existing marker without importing again', async () => {
    const directory = await createLegacyDirectoryAsync();
    await writeFile(join(directory, 'projects', MARKER), 'v1\n');

    const repository = await createProjectRepositoryLocalAsync({ directory });

    expect(await projects.read(repository, 'first-project')).toBeNull();
  });

  test('fails closed on an invalid existing marker and leaves it untouched', async () => {
    const directory = await createLegacyDirectoryAsync();
    await writeFile(join(directory, 'projects', MARKER), 'v');

    await expect(createProjectRepositoryLocalAsync({ directory })).rejects.toThrow(
      'Project migration marker is invalid.',
    );
    expect(await readFile(join(directory, 'projects', MARKER), 'utf8')).toBe('v');
  });

  test('rejects a symbolic-link marker without following it', async () => {
    const directory = await createLegacyDirectoryAsync();
    const target = join(directory, 'outside');
    await writeFile(target, 'v1\n');
    await symlink(target, join(directory, 'projects', MARKER));

    await expect(createProjectRepositoryLocalAsync({ directory })).rejects.toThrow(
      'Project migration marker is invalid.',
    );
    expect(await readFile(target, 'utf8')).toBe('v1\n');
  });
});
