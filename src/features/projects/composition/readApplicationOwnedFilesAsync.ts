import { lstat, readFile } from 'node:fs/promises';

import type { AppManifest } from '@ankhorage/contracts';
import { resolveFileSystemPathWithinRoot } from '@ankhorage/utility/node/fs';

import type { MaterializationFile } from './createMaterializationFileSystem.js';

/***
 * Collect the files an application owns itself: its canonical manifest and the bundled media that
 * the manifest declares. Nothing else is read from the application directory.
 */
export async function readApplicationOwnedFilesAsync(
  applicationDirectory: string,
  manifest: AppManifest,
): Promise<readonly MaterializationFile[]> {
  const assetPaths = new Set(
    Object.values(manifest.media?.assets ?? {}).flatMap(({ source }) =>
      source.kind === 'bundled' ? [source.path] : [],
    ),
  );
  const assets = await Promise.all(
    [...assetPaths].map(async (relativePath) => ({
      relativePath,
      source: await readApplicationAssetAsync(applicationDirectory, relativePath),
    })),
  );
  return [
    { relativePath: 'ankh.config.json', source: `${JSON.stringify(manifest, null, 2)}\n` },
    ...assets,
  ];
}

/*** Read one declared asset as a regular file that stays inside the application directory. */
async function readApplicationAssetAsync(
  applicationDirectory: string,
  relativePath: string,
): Promise<Uint8Array> {
  const assetPath = resolveFileSystemPathWithinRoot(applicationDirectory, relativePath);
  const stats = await lstat(assetPath);
  if (!stats.isFile()) {
    throw new Error(`Application asset must be a regular file: ${relativePath}`);
  }
  return readFile(assetPath);
}
