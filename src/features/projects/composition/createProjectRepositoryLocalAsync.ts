import { constants, mkdir, open } from 'node:fs/promises';
import { resolve } from 'node:path';

import { createFsDbAdapter } from '@ankhorage/db-fs';

import { createProjectRepositoryDb } from '../adapters/createProjectRepositoryDb.js';
import { migrateProjectFilesToDbAsync } from '../adapters/migrateProjectFilesToDbAsync.js';
import type { ProjectRepository } from '../ports/ProjectRepository.js';

type CreateProjectRepositoryLocalOptions = Readonly<{ directory: string }>;

/*** Create local project persistence over db-fs and safely import any legacy project documents. */
export async function createProjectRepositoryLocalAsync(
  options: CreateProjectRepositoryLocalOptions,
): Promise<ProjectRepository> {
  const directory = resolve(options.directory);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await assertStorageDirectoryAsync(directory);
  const repository = createProjectRepositoryDb({
    db: createFsDbAdapter({ directory }),
    tenantId: 'local',
  });
  await migrateProjectFilesToDbAsync({ directory, repository });
  return repository;
}

/*** Confirm that the configured persistence root itself cannot be a symbolic link. */
async function assertStorageDirectoryAsync(directory: string): Promise<void> {
  const handle = await open(
    directory,
    constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
  );
  try {
    if (!(await handle.stat()).isDirectory())
      throw new Error('Project storage must be a directory.');
  } finally {
    await handle.close();
  }
}
