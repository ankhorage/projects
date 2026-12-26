import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createTemplateArtifact } from '@ankhorage/templates';
import { afterEach, describe, expect, test } from 'bun:test';

import { createExpoProjectMaterializer } from '../src/index.js';

const directories: string[] = [];
const template = {
  category: 'utilities_tools',
  slug: 'minimal-application',
  selector: 'utilities_tools/minimal-application',
} as const;

afterEach(async () =>
  Promise.all(
    directories.splice(0).map(async (directory) => rm(directory, { recursive: true, force: true })),
  ),
);

describe('materialized package manager evidence', () => {
  test('declares Bun and writes the lockfile resolved for the final package manifest', async () => {
    const targetDirectory = await createTargetAsync();
    const resolved: string[] = [];

    const result = await materializeAsync(targetDirectory, (packageSource) => {
      resolved.push(packageSource);
      return Promise.resolve('resolved lockfile');
    });

    const packageSource = await readFile(join(targetDirectory, 'package.json'), 'utf8');
    expect(resolved).toEqual([packageSource]);
    expect((JSON.parse(packageSource) as { packageManager: string }).packageManager).toMatch(
      /^bun@\d+\.\d+\.\d+$/u,
    );
    expect(await readFile(join(targetDirectory, 'bun.lock'), 'utf8')).toBe('resolved lockfile');
    expect(result.files).toContain('bun.lock');
  });

  test('leaves the target empty when the lockfile cannot be resolved', async () => {
    const targetDirectory = await createTargetAsync();

    const failure = materializeAsync(targetDirectory, () =>
      Promise.reject(new Error('registry unavailable')),
    );

    await expect(failure).rejects.toThrow('registry unavailable');
    expect(await readdir(targetDirectory)).toEqual([]);
  });
});

async function createTargetAsync(): Promise<string> {
  const parent = await mkdtemp(join(tmpdir(), 'projects-lockfile-'));
  directories.push(parent);
  const target = join(parent, 'generated');
  await mkdir(target);
  return target;
}

async function materializeAsync(
  targetDirectory: string,
  resolveLockfileAsync: (packageSource: string) => Promise<string>,
) {
  const materializer = createExpoProjectMaterializer({
    targetDirectory,
    resolveLockfileAsync,
    navigator: {
      bindings: { screens: {}, guards: {} },
      platform: 'web',
      expoRouterVersion: '58.0.35',
    },
  });
  const manifest = createTemplateArtifact(template).manifest;
  return materializer.materializeAsync({
    project: {
      id: 'demo',
      name: 'Demo',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      template,
      manifest: { draft: null, revisions: [] },
    },
    revision: { id: 'revision-1', savedAt: '2026-01-01T00:00:00.000Z', manifest },
  });
}
