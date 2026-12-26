import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

/*** Resolve one package manifest's Bun lockfile without installing packages or running scripts. */
export async function resolveBunLockfileAsync(packageSource: string): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'ankhorage-lockfile-'));
  try {
    await writeFile(join(directory, 'package.json'), packageSource);
    await promisify(execFile)('bun', ['install', '--lockfile-only', '--ignore-scripts'], {
      cwd: directory,
      maxBuffer: 16 * 1024 * 1024,
      timeout: 120_000,
    });
    return await readFile(join(directory, 'bun.lock'), 'utf8');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
