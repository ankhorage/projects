import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { AppManifest } from '@ankhorage/contracts';
import { afterEach, describe, expect, test } from 'bun:test';

import { createExpoProjectMaterializer } from '../src/index.js';
import type { Project } from '../src/index.js';
import { createManifest } from './support/createManifest.js';

const directories: string[] = [];
const timestamp = '2026-12-29T00:00:00.000Z';
const logoPath = 'assets/images/logo.png';

afterEach(async () =>
  Promise.all(
    directories.splice(0).map(async (directory) => rm(directory, { recursive: true, force: true })),
  ),
);

describe('application-owned materialization', () => {
  test('writes the own manifest and declared assets without template provenance', async () => {
    const workspace = await createWorkspaceAsync();
    const manifest = createManifestWithLogo();
    await writeFile(join(workspace.application, logoPath), 'logo');
    await writeFile(join(workspace.application, 'assets/images/unused.png'), 'unused');

    const result = await materializeAsync(workspace, manifest);

    expect(result.files).toEqual(expect.arrayContaining(['ankh.config.json', logoPath]));
    expect(result.files).not.toContain('ankh.template.json');
    expect(result.files).not.toContain('assets/images/unused.png');
    expect(await readFile(join(workspace.target, logoPath), 'utf8')).toBe('logo');
    expect(JSON.parse(await readFile(join(workspace.target, 'ankh.config.json'), 'utf8'))).toEqual(
      manifest,
    );
  });

  test('rejects a declared asset that the application does not have', async () => {
    const workspace = await createWorkspaceAsync();

    await expect(materializeAsync(workspace, createManifestWithLogo())).rejects.toThrow('ENOENT');
    expect(await readdir(workspace.target)).toEqual([]);
  });

  test('rejects an asset that links outside the application directory', async () => {
    const workspace = await createWorkspaceAsync();
    const outside = join(workspace.root, 'secret.txt');
    await writeFile(outside, 'secret');
    await symlink(outside, join(workspace.application, logoPath));

    await expect(materializeAsync(workspace, createManifestWithLogo())).rejects.toThrow(
      'escaped the allowed root',
    );
    expect(await readdir(workspace.target)).toEqual([]);
  });

  test('rejects mixing application ownership with template provenance', async () => {
    const workspace = await createWorkspaceAsync();
    const template = {
      category: 'books_reading',
      slug: 'reader',
      selector: 'books_reading/reader',
    } as const;

    await expect(materializeAsync(workspace, createOwnManifest(), { template })).rejects.toThrow(
      'cannot be both application-owned and template-based',
    );
    expect(await readdir(workspace.target)).toEqual([]);
  });
});

/*** Create isolated application and empty target directories. */
async function createWorkspaceAsync() {
  const root = await mkdtemp(join(tmpdir(), 'ankhorage-projects-application-'));
  directories.push(root);
  const application = join(root, 'application');
  const target = join(root, 'target');
  await mkdir(join(application, 'assets/images'), { recursive: true });
  await mkdir(target);
  return { root, application, target };
}

/*** Route the canonical test manifest to one screen so Navigator can materialize it. */
function createOwnManifest(): AppManifest {
  return {
    ...createManifest(),
    navigator: {
      type: 'stack',
      initialRouteName: 'home',
      routes: [{ name: 'home', path: '/home', screenId: 'home' }],
    },
    screens: { home: { id: 'home', name: 'Home', root: { id: 'home-root', type: 'Screen' } } },
  };
}

/*** Declare one bundled image on the canonical test manifest. */
function createManifestWithLogo(): AppManifest {
  return {
    ...createOwnManifest(),
    media: {
      assets: {
        logo: {
          id: 'logo',
          kind: 'image',
          name: 'Logo',
          source: { kind: 'bundled', path: logoPath },
        },
      },
    },
  };
}

/*** Materialize one stored revision through the public application-owned path. */
async function materializeAsync(
  workspace: Readonly<{ application: string; target: string }>,
  manifest: AppManifest,
  projectFields: Pick<Project, 'template'> = {},
) {
  const revision = { id: 'revision-1', manifest, savedAt: timestamp };
  const project: Project = {
    ...projectFields,
    createdAt: timestamp,
    id: 'example',
    manifest: { draft: null, revisions: [revision] },
    name: 'Example',
    updatedAt: timestamp,
  };
  return createExpoProjectMaterializer({
    applicationDirectory: workspace.application,
    navigator: {
      bindings: { screens: {}, guards: {} },
      platform: 'web',
      expoRouterVersion: '58.0.35',
    },
    resolveLockfileAsync: () => Promise.resolve('{}\n'),
    targetDirectory: workspace.target,
  }).materializeAsync({ project, revision });
}
