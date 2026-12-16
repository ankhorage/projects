import type { Dirent } from 'node:fs';
import { constants, link, open, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { isDeepEqual, isRecord } from '@ankhorage/utility/object';

import type { Project } from '../../../types/projects.js';
import { isProject } from '../domain/isProject.js';
import type { ProjectRepository } from '../ports/ProjectRepository.js';

type StoredProjectW1 = Readonly<{ project: StoredProjectW1Value; version: 1 }>;
type StoredProjectW1Value = Readonly<{
  createdAt: string;
  id: string;
  name: string;
  updatedAt: string;
  manifest?: never;
}>;
type StoredProjectW2 = Readonly<{ project: Project; version: 1 }>;
const MIGRATION_MARKER = '.projects-db-fs-migrated-v1';
const MARKER_CONTENT = 'v1\n';

/*** Import validated legacy project files into the canonical repository without changing the source.
 *
 * A source document is never overwritten or removed. Repeating an import accepts an equal
 * destination project and rejects a divergent destination so an operator can resolve it safely.
 */
export async function migrateProjectFilesToDbAsync(input: {
  readonly directory: string;
  readonly repository: ProjectRepository;
}): Promise<void> {
  const directory = join(input.directory, 'projects');
  const entries = await readLegacyDirectoryAsync(directory);
  if (entries.length === 0 || (await hasMigrationMarkerAsync(directory))) return;
  const sourceProjects = await readLegacyProjectsAsync(directory, entries);
  for (const project of sourceProjects) await importProjectAsync(input.repository, project);
  await writeMigrationMarkerAsync(directory);
}

/*** Read every legacy project regular file after validating its containing directory. */
async function readLegacyProjectsAsync(
  directory: string,
  entries: readonly Dirent[],
): Promise<readonly Project[]> {
  return Promise.all(
    entries
      .filter((entry) => entry.name.endsWith('.json'))
      .sort((left, right) => left.name.localeCompare(right.name))
      .map(async (entry) => readLegacyProjectAsync(directory, entry.name, entry.isSymbolicLink())),
  );
}

/*** Accept one exact completion marker without following a symbolic link. */
async function hasMigrationMarkerAsync(directory: string): Promise<boolean> {
  const path = join(directory, MIGRATION_MARKER);
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    if (
      !(await handle.stat()).isFile() ||
      (await handle.readFile({ encoding: 'utf8' })) !== MARKER_CONTENT
    ) {
      throw new Error('Project migration marker is invalid.');
    }
    return true;
  } catch (error: unknown) {
    if (isMissingPathError(error)) return false;
    if (isSymlinkError(error)) {
      throw new Error('Project migration marker is invalid.', { cause: error });
    }
    throw error;
  } finally {
    await handle?.close();
  }
}

/*** Publish a complete completion marker atomically, only after every source project is imported.
 *
 * The full content is written to a private temporary file first and then linked to the marker
 * name. A link never replaces an existing destination, so a crash leaves either no marker or a
 * complete one, and a retry can always proceed. The temporary file is removed afterwards.
 */
async function writeMigrationMarkerAsync(directory: string): Promise<void> {
  const path = join(directory, MIGRATION_MARKER);
  const temporaryPath = `${path}.${crypto.randomUUID()}.tmp`;
  try {
    await writeCompleteFileAsync(temporaryPath, MARKER_CONTENT);
    await link(temporaryPath, path);
  } catch (error: unknown) {
    if (!isExistingPathError(error)) throw error;
    // A concurrent constructor won the exclusive publication; its marker must be valid.
    if (!(await hasMigrationMarkerAsync(directory))) {
      throw new Error('Project migration marker is invalid.', { cause: error });
    }
  } finally {
    await rm(temporaryPath, { force: true });
  }
}

/*** Create a new private file exclusively, write its whole content, and flush it to storage. */
async function writeCompleteFileAsync(path: string, content: string): Promise<void> {
  const handle = await open(
    path,
    constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
    0o600,
  );
  try {
    await handle.writeFile(content, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/*** Open the legacy directory without following a symlink, or treat its absence as no migration. */
async function readLegacyDirectoryAsync(directory: string) {
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    handle = await open(
      directory,
      constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
    );
    if (!(await handle.stat()).isDirectory())
      throw new Error('Project storage must be a directory.');
    return await readdir(directory, { withFileTypes: true });
  } catch (error: unknown) {
    if (isMissingPathError(error)) return [];
    if (isSymlinkError(error)) {
      throw new Error('Project storage must be a directory.', { cause: error });
    }
    throw error;
  } finally {
    await handle?.close();
  }
}

/*** Read one regular legacy JSON document without following a symlink. */
async function readLegacyProjectAsync(
  directory: string,
  fileName: string,
  isSymbolicLink: boolean,
): Promise<Project> {
  if (isSymbolicLink)
    throw new Error(`Project storage entry '${fileName}' must be a regular file.`);
  const expectedId = projectIdFromFileName(fileName);
  const path = join(directory, fileName);
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    if (!(await handle.stat()).isFile()) {
      throw new Error(`Project storage entry '${fileName}' must be a regular file.`);
    }
    const stored = JSON.parse(await handle.readFile({ encoding: 'utf8' })) as unknown;
    const project = parseStoredProject(stored);
    if (project?.id !== expectedId) {
      throw new Error(`Project storage entry '${fileName}' is invalid.`);
    }
    return project;
  } catch (error: unknown) {
    if (isSymlinkError(error)) {
      throw new Error(`Project storage entry '${fileName}' must be a regular file.`, {
        cause: error,
      });
    }
    throw error;
  } finally {
    await handle?.close();
  }
}

/*** Convert a validated legacy filename to its canonical identity. */
function projectIdFromFileName(fileName: string): string {
  const id = fileName.slice(0, -'.json'.length);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) {
    throw new Error(`Project storage entry '${fileName}' is invalid.`);
  }
  return id;
}

/*** Validate and normalize either historical W1 or canonical W2 project data. */
function parseStoredProject(value: unknown): null | Project {
  if (isStoredProjectW1(value)) {
    return { ...value.project, manifest: { draft: null, revisions: [] } };
  }
  return isStoredProjectW2(value) ? value.project : null;
}

/*** Recognize the published W1 document shape, which intentionally had no manifest field. */
function isStoredProjectW1(value: unknown): value is StoredProjectW1 {
  if (!isRecord(value)) return false;
  const { project } = value;
  return (
    value.version === 1 &&
    isRecord(project) &&
    typeof project.id === 'string' &&
    typeof project.name === 'string' &&
    typeof project.createdAt === 'string' &&
    typeof project.updatedAt === 'string' &&
    !('manifest' in project)
  );
}

/*** Recognize the immutable-revision-capable W2 project document. */
function isStoredProjectW2(value: unknown): value is StoredProjectW2 {
  return isRecord(value) && value.version === 1 && isProject(value.project);
}

/*** Insert one source project, permitting only a structurally identical prior import. */
async function importProjectAsync(repository: ProjectRepository, project: Project): Promise<void> {
  const existing = await repository.readAsync(project.id);
  if (existing !== null) return assertEqualProject(existing, project);
  try {
    await repository.createAsync(project);
  } catch (error: unknown) {
    const concurrent = await repository.readAsync(project.id);
    if (concurrent !== null) return assertEqualProject(concurrent, project);
    throw error;
  }
}

/*** Reject a destination identity whose canonical data differs from the source document. */
function assertEqualProject(existing: Project, source: Project): void {
  if (!isDeepEqual(existing, source)) {
    throw new Error(`Legacy project '${source.id}' conflicts with persisted project data.`);
  }
}

/*** Identify absence without treating other filesystem failures as an empty legacy store. */
function isMissingPathError(error: unknown): error is NodeJS.ErrnoException {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}

/*** Identify an existing path when concurrent migration has already written its marker. */
function isExistingPathError(error: unknown): error is NodeJS.ErrnoException {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'EEXIST';
}

/*** Identify a no-follow failure caused by a symbolic link. */
function isSymlinkError(error: unknown): error is NodeJS.ErrnoException {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ELOOP';
}
