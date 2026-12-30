import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { AppManifest } from '@ankhorage/contracts';
import { afterEach, describe, expect, test } from 'bun:test';

import { createExpoProjectMaterializer } from '../src/index.js';
import type { CreateExpoProjectMaterializerInput, Project } from '../src/index.js';
import { createManifest } from './support/createManifest.js';

const directories: string[] = [];
const timestamp = '2026-12-29T00:00:00.000Z';
const executor = {
  exportName: 'executeApplicationCapabilityAsync',
  moduleSpecifier: '@/application/capabilities',
};

afterEach(async () =>
  Promise.all(
    directories.splice(0).map(async (directory) => rm(directory, { recursive: true, force: true })),
  ),
);

describe('host extension materialization', () => {
  test('forwards both extensions to the generated Runtime scaffold', async () => {
    const { packageSource, shellSource } = await materializeAsync({
      applicationCapabilityExecutor: executor,
      sameOriginInternalApiIds: ['content'],
    });

    expect(shellSource).toContain(
      `import { ${executor.exportName} as generatedApplicationCapabilityExecutor } from '${executor.moduleSpecifier}';`,
    );
    expect(shellSource).toContain('const apiIds: readonly string[] = ["content"];');
    expect(packageSource).toMatch(/"@ankhorage\/expo-runtime": "\^\d+\.\d+\.\d+"/u);
  });

  test('forwards the application binding context to the generated Runtime shell', async () => {
    const { shellSource } = await materializeAsync({
      applicationBindingContext: {
        exportName: 'resolveApplicationBindingContext',
        moduleSpecifier: '@/application/bindingContext',
        statePaths: ['palette.seed'],
      },
    });

    expect(shellSource).toContain(
      "import { resolveApplicationBindingContext as generatedApplicationBindingContext } from '@/application/bindingContext';",
    );
    expect(shellSource).toContain('const statePaths: readonly string[] = ["palette.seed"];');
  });

  test('declares application dependencies in the generated package and its lockfile', async () => {
    const lockfileSources: string[] = [];
    const { packageSource } = await materializeAsync({
      applicationDependencies: { '@ankhorage/color-theory': '^0.1.0' },
      resolveLockfileAsync: (source) => {
        lockfileSources.push(source);
        return Promise.resolve('{}\n');
      },
    });

    expect(packageSource).toContain('"@ankhorage/color-theory": "^0.1.0"');
    expect(lockfileSources).toEqual([packageSource]);
  });

  test('rejects an application range that conflicts with a generated dependency', async () => {
    await expect(
      materializeAsync({ applicationDependencies: { '@ankhorage/expo-runtime': '0.0.1' } }),
    ).rejects.toThrow("Application dependency '@ankhorage/expo-runtime' range '0.0.1' conflicts");
  });

  test('forwards application components to the generated Runtime component registry', async () => {
    const { registrySource } = await materializeAsync({
      componentRegistryEntries: [
        {
          type: 'ContentBoard',
          exportName: 'ContentBoard',
          moduleSpecifier: '@/application/components',
        },
      ],
    });

    expect(registrySource).toContain(
      "import { ContentBoard as GeneratedApplicationComponent0 } from '@/application/components';",
    );
    expect(registrySource).toContain("'ContentBoard': GeneratedApplicationComponent0,");
    expect(registrySource).toMatch(
      /import \{[^}]*\bScreen\b[^}]*\} from '@ankhorage\/zora\/layout';/u,
    );
  });

  test('composes no extension by default', async () => {
    const { registrySource, shellSource } = await materializeAsync({});

    expect(registrySource).not.toContain('GeneratedApplicationComponent');
    expect(shellSource).not.toContain('generatedApplicationCapabilityExecutor');
    expect(shellSource).not.toContain('routeSameOriginRuntimeOperations');
    expect(shellSource).not.toContain('generatedApplicationBindingContext');
  });

  test('leaves the Runtime-owned validation of extensions in place', async () => {
    await expect(materializeAsync({ sameOriginInternalApiIds: ['missing'] })).rejects.toThrow(
      "Same-origin API 'missing' is not a declared internal API.",
    );
  });
});

/*** Declare one internal API on a routed canonical test manifest. */
function createInternalApiManifest(): AppManifest {
  const manifest = createManifest();
  return {
    ...manifest,
    infra: {
      ...manifest.infra,
      apis: {
        content: {
          id: 'content',
          origin: 'internal',
          protocol: 'rest',
          basePath: '/internal/content',
          endpoints: {},
        },
      },
    },
    navigator: {
      type: 'stack',
      initialRouteName: 'home',
      routes: [{ name: 'home', path: '/home', screenId: 'home' }],
    },
    screens: { home: { id: 'home', name: 'Home', root: { id: 'home-root', type: 'Screen' } } },
  };
}

/*** Materialize the manifest through the public API and read the files the extensions affect. */
async function materializeAsync(
  extensions: Pick<
    CreateExpoProjectMaterializerInput,
    | 'applicationBindingContext'
    | 'applicationCapabilityExecutor'
    | 'applicationDependencies'
    | 'componentRegistryEntries'
    | 'resolveLockfileAsync'
    | 'sameOriginInternalApiIds'
  >,
) {
  const root = await mkdtemp(join(tmpdir(), 'projects-host-extensions-'));
  directories.push(root);
  await mkdir(join(root, 'target'));
  const revision = { id: 'revision-1', manifest: createInternalApiManifest(), savedAt: timestamp };
  const project: Project = {
    createdAt: timestamp,
    id: 'example',
    manifest: { draft: null, revisions: [revision] },
    name: 'Example',
    updatedAt: timestamp,
  };
  await createExpoProjectMaterializer({
    resolveLockfileAsync: () => Promise.resolve('{}\n'),
    ...extensions,
    applicationDirectory: root,
    navigator: {
      bindings: { screens: {}, guards: {} },
      platform: 'web',
      expoRouterVersion: '58.0.35',
    },
    targetDirectory: join(root, 'target'),
  }).materializeAsync({ project, revision });
  return {
    packageSource: await readFile(join(root, 'target', 'package.json'), 'utf8'),
    registrySource: await readFile(
      join(root, 'target/src/generated/runtimeComponentRegistry.tsx'),
      'utf8',
    ),
    shellSource: await readFile(join(root, 'target/src/generated/runtimeShell.tsx'), 'utf8'),
  };
}
