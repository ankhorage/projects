import { lstat, mkdir, readdir, realpath, writeFile } from 'node:fs/promises';
import { basename, dirname, relative, resolve } from 'node:path';

/*** File content emitted by an owner before Projects writes it into a caller-owned directory. */
export type MaterializationFile = Readonly<{ relativePath: string; source: string | Uint8Array }>;

/*** Filesystem boundary shared by Projects materializers that write into caller-owned empty directories. */
export interface MaterializationFileSystem {
  assertSafeRelativePath(directory: string, candidate: string): string;
  assertEmptyTargetDirectoryAsync(target: string): Promise<string>;
  writeFilesAsync(targetDirectory: string, files: readonly MaterializationFile[]): Promise<void>;
}

/*** Create the guarded filesystem boundary used by Projects materialization compositions. */
export function createMaterializationFileSystem(): MaterializationFileSystem {
  return { assertSafeRelativePath, assertEmptyTargetDirectoryAsync, writeFilesAsync };
}

/*** Resolve one existing, empty, non-symlink target directory before writing any output. */
async function assertEmptyTargetDirectoryAsync(target: string): Promise<string> {
  const resolvedTarget = resolve(target);
  const stats = await lstat(resolvedTarget);
  if (!stats.isDirectory() || stats.isSymbolicLink()) {
    throw new Error(`Materialization target must be a regular directory: ${resolvedTarget}`);
  }
  if ((await readdir(resolvedTarget)).length > 0) {
    throw new Error(`Materialization target must be empty: ${resolvedTarget}`);
  }
  return realpath(resolvedTarget);
}

/*** Write all materialized files with exclusive creation so no existing caller file is overwritten. */
async function writeFilesAsync(
  targetDirectory: string,
  files: readonly MaterializationFile[],
): Promise<void> {
  for (const file of files) {
    const relativePath = assertSafeRelativePath(targetDirectory, file.relativePath);
    const targetPath = resolve(targetDirectory, relativePath);
    await mkdir(dirname(targetPath), { recursive: true });
    await writeFile(targetPath, file.source, { flag: 'wx' });
  }
}

/*** Ensure an owner-reported project-relative path never crosses its designated directory. */
function assertSafeRelativePath(directory: string, candidate: string): string {
  const resolvedPath = resolve(directory, candidate);
  const pathRelative = relative(directory, resolvedPath);
  if (
    candidate.length === 0 ||
    pathRelative.length === 0 ||
    pathRelative === '..' ||
    pathRelative.startsWith('../') ||
    basename(resolvedPath) === '..'
  ) {
    throw new Error(`Materialized file path escapes its target directory: ${candidate}`);
  }
  return pathRelative;
}
