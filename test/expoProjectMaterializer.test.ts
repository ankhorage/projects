import { mkdtemp, mkdir, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'bun:test';
import type { AppManifest } from '@ankhorage/contracts';
import type { InfraLedger } from '@ankhorage/contracts/infra';
import { createZefixPublicRestApi } from '@ankhorage/data-sources';
import {
  resolveExpoRuntimeGeneratedAppScaffold,
  resolveExpoRuntimeGeneratedAppSources,
} from '@ankhorage/expo-runtime/generated-app';
import { resolveExpoRuntimePlan } from '@ankhorage/expo-runtime/planning';
import { createTemplateArtifact } from '@ankhorage/templates';
import {
  createExpoProjectMaterializer,
  materializePlainExpoAppAsync,
  UWM_HOST_OPERATIONS,
} from '../src/index.js';
import type { Project, ProjectManifestRevision, ProjectTemplateSelection } from '../src/index.js';
import type { SocialManagerDeclarativeHostMaterialization } from '../src/index.js';

const directories: string[] = [];
const stubLockfileAsync = () => Promise.resolve('{}\n');
const uwmCapabilityRequirements = [
  'projects.uwm.files.upload',
  'projects.uwm.files.download',
  'projects.uwm.lab.import',
  'projects.uwm.science.export',
  'projects.uwm.events.candidates',
  'projects.uwm.events.evidence',
  'projects.uwm.measurements.compare',
] as const;

afterEach(async () =>
  Promise.all(
    directories.map(async (directory) => rm(directory, { recursive: true, force: true })),
  ),
);

describe('createExpoProjectMaterializer', () => {
  test('materializes the published Templates 12.9.8 minimal-application starter', async () => {
    const parentDirectory = await createDirectoryAsync();
    const targetDirectory = join(parentDirectory, 'generated');
    const manifest = createTemplateArtifact({
      category: 'utilities_tools',
      slug: 'minimal-application',
    }).manifest;
    await mkdir(targetDirectory);
    const materializer = createExpoProjectMaterializer({
      resolveLockfileAsync: stubLockfileAsync,
      targetDirectory,
      template: { category: 'utilities_tools', slug: 'minimal-application' },
      navigator: {
        bindings: { screens: {}, guards: {} },
        platform: 'web',
        expoRouterVersion: '58.0.35',
      },
    });

    const result = await materializer.materializeAsync({
      project: createProject({ category: 'utilities_tools', slug: 'minimal-application' }),
      revision: { ...createRevision(), manifest },
    });

    expect(result.files).toEqual(
      expect.arrayContaining([
        'ankh.config.json',
        'ankh.template.json',
        'app.config.ts',
        'package.json',
        'src/ankh.manifest.ts',
      ]),
    );
  });

  test('materializes one immutable revision into an empty caller-owned Expo target', async () => {
    const parentDirectory = await createDirectoryAsync();
    const targetDirectory = join(parentDirectory, 'generated');
    const revision = createRevision();
    const runtimePlan = resolveExpoRuntimePlan(revision.manifest);
    const scaffold = resolveExpoRuntimeGeneratedAppScaffold(revision.manifest, runtimePlan, {});
    const scaffoldPackageJson = JSON.parse(
      scaffold.files.find(
        ({ relativePath }: { readonly relativePath: string }) => relativePath === 'package.json',
      )?.source ?? '',
    ) as { dependencies: Record<string, string> };
    await mkdir(targetDirectory);
    const materializer = createExpoProjectMaterializer({
      resolveLockfileAsync: stubLockfileAsync,
      targetDirectory,
      navigator: {
        bindings: { screens: {}, guards: {} },
        platform: 'web',
        expoRouterVersion: '58.0.35',
      },
    });

    const result = await materializer.materializeAsync({
      project: createProject(),
      revision,
    });

    expect(result).toMatchObject({
      projectId: 'reader-project',
      revisionId: 'revision-1',
      targetDirectory: await realpath(targetDirectory),
    });
    expect(result.files).toEqual(
      expect.arrayContaining([
        'README.md',
        'ankh.config.json',
        'ankh.template.json',
        'app.config.ts',
        'assets/images/the-jungle-book.png',
        'package.json',
        'src/app/_layout.tsx',
        'src/ankh.manifest.ts',
        'src/generated/runtimeManifestScreens.tsx',
        'src/generated/runtimeShell.tsx',
      ]),
    );
    const packageJson = JSON.parse(
      await readFile(join(targetDirectory, 'package.json'), 'utf8'),
    ) as {
      dependencies: Record<string, string>;
    };
    expect(packageJson.dependencies.expo).toBe(scaffoldPackageJson.dependencies.expo);
    expect(packageJson.dependencies['expo-router']).toBe(
      scaffoldPackageJson.dependencies['expo-router'],
    );
    expect(packageJson).toMatchObject({
      main: 'expo-router/entry',
      devDependencies: {
        '@ankhorage/ankh': expect.stringMatching(/^\^0\./),
        '@ankhorage/devtools': expect.stringMatching(/^\^3\./),
        typescript: '~6.0.3',
      },
      scripts: {
        'devtools:sync': 'ankh devtools sync .',
      },
    });
    expect(await readFile(join(targetDirectory, 'src/app/_layout.tsx'), 'utf8')).toContain('Stack');
    expect(await readFile(join(targetDirectory, 'src/app/_layout.tsx'), 'utf8')).toContain(
      'GeneratedRuntimeShell',
    );
    expect(
      await readFile(join(targetDirectory, 'src/generated/runtimeShell.tsx'), 'utf8'),
    ).not.toContain('operationInvalidationSource');
    expect(await readFile(join(targetDirectory, 'src/ankh.manifest.ts'), 'utf8')).toMatch(
      /^import type \{ AppManifest \} from '@ankhorage\/contracts';\n\nexport default JSON\.parse\(\n  '/u,
    );
  });

  test('materializes a legacy project with its explicitly configured published template selector', async () => {
    const parentDirectory = await createDirectoryAsync();
    const targetDirectory = join(parentDirectory, 'generated');
    await mkdir(targetDirectory);
    const materializer = createExpoProjectMaterializer({
      resolveLockfileAsync: stubLockfileAsync,
      targetDirectory,
      template: { category: 'books_reading' as const, slug: 'reader' },
      navigator: {
        bindings: { screens: {}, guards: {} },
        platform: 'web',
        expoRouterVersion: '58.0.35',
      },
    });

    const result = await materializer.materializeAsync({
      project: createLegacyProject(),
      revision: createRevision(),
    });

    expect(result.files).toContain('ankh.template.json');
    expect(await readFile(join(targetDirectory, 'ankh.template.json'), 'utf8')).toContain(
      'books_reading/reader',
    );
  });

  test('rejects a legacy project with no explicit template selector', async () => {
    const parentDirectory = await createDirectoryAsync();
    const targetDirectory = join(parentDirectory, 'generated');
    await mkdir(targetDirectory);
    const materializer = createExpoProjectMaterializer({
      resolveLockfileAsync: stubLockfileAsync,
      targetDirectory,
      navigator: {
        bindings: { screens: {}, guards: {} },
        platform: 'web',
        expoRouterVersion: '58.0.35',
      },
    });

    await expect(
      materializer.materializeAsync({ project: createLegacyProject(), revision: createRevision() }),
    ).rejects.toThrow('has no verified template provenance');
  });

  test('rejects a configured selector that conflicts with persisted template provenance', async () => {
    const parentDirectory = await createDirectoryAsync();
    const targetDirectory = join(parentDirectory, 'generated');
    await mkdir(targetDirectory);
    const materializer = createExpoProjectMaterializer({
      resolveLockfileAsync: stubLockfileAsync,
      targetDirectory,
      template: { category: 'books_reading', slug: 'reader' },
      navigator: {
        bindings: { screens: {}, guards: {} },
        platform: 'web',
        expoRouterVersion: '58.0.35',
      },
    });

    await expect(
      materializer.materializeAsync({
        project: createProject({ category: 'business_productivity', slug: 'acquisition' }),
        revision: createRevision(),
      }),
    ).rejects.toThrow('template provenance conflicts');
  });

  test('refuses a nonempty target before an owner materializer can write into it', async () => {
    const parentDirectory = await createDirectoryAsync();
    const targetDirectory = join(parentDirectory, 'generated');
    await mkdir(targetDirectory);
    await writeFile(join(targetDirectory, 'keep.txt'), 'keep');
    const materializer = createExpoProjectMaterializer({
      resolveLockfileAsync: stubLockfileAsync,
      targetDirectory,
      template: { category: 'books_reading', slug: 'reader' },
      navigator: {
        bindings: { screens: {}, guards: {} },
        platform: 'web',
        expoRouterVersion: '58.0.35',
      },
    });

    await expect(
      materializer.materializeAsync({ project: createProject(), revision: createRevision() }),
    ).rejects.toThrow('Materialization target must be empty');
    expect(await readFile(join(targetDirectory, 'keep.txt'), 'utf8')).toBe('keep');
  });

  test('escapes every manifest string safely in the generated TypeScript source', async () => {
    const parentDirectory = await createDirectoryAsync();
    const targetDirectory = join(parentDirectory, 'generated');
    await mkdir(targetDirectory);
    const materializer = createExpoProjectMaterializer({
      resolveLockfileAsync: stubLockfileAsync,
      targetDirectory,
      template: { category: 'books_reading', slug: 'reader' },
      navigator: {
        bindings: { screens: {}, guards: {} },
        platform: 'web',
        expoRouterVersion: '58.0.35',
      },
    });
    const revision = createRevision();

    await materializer.materializeAsync({
      project: createProject(),
      revision: {
        ...revision,
        manifest: {
          ...revision.manifest,
          metadata: { ...revision.manifest.metadata, name: "Reader\u0000's\u2028name" },
        },
      },
    });

    expect(await readFile(join(targetDirectory, 'src/ankh.manifest.ts'), 'utf8')).toContain(
      "Reader\\\\u0000\\'s\\\\u2028name",
    );
  });

  test('materializes Runtime-owned manifest screens with their published bindings and dependencies', async () => {
    const parentDirectory = await createDirectoryAsync();
    const targetDirectory = join(parentDirectory, 'generated');
    const manifest = createRuntimeScreenManifest();
    const runtime = resolveExpoRuntimeGeneratedAppSources(
      manifest,
      resolveExpoRuntimePlan(manifest),
      {
        manifestModuleSpecifier: '../ankh.manifest',
        screenModuleSpecifier: '@/generated/runtimeManifestScreens',
      },
    );
    const homeBinding = runtime.navigatorBindings.screens.home;
    expect(homeBinding).toBeDefined();
    expect(runtime.navigatorBindings).toEqual({
      brandingMediaResolver: {
        module: '@/generated/runtimeNavigatorAppearance',
        exportName: 'resolveNavigatorBrandingMedia',
      },
      guards: {},
      screens: {
        home: {
          module: '@/generated/runtimeManifestScreens',
          exportName: 'ManifestScreen0',
        },
      },
      themeRoleResolver: {
        module: '@/generated/runtimeNavigatorAppearance',
        exportName: 'resolveNavigatorThemeRole',
      },
    });
    await mkdir(targetDirectory);
    const materializer = createExpoProjectMaterializer({
      resolveLockfileAsync: stubLockfileAsync,
      targetDirectory,
      template: { category: 'books_reading', slug: 'reader' },
      navigator: {
        // A matching caller binding remains supported and merges with the Runtime-owned binding.
        bindings: { guards: {}, screens: { home: homeBinding! } },
        platform: 'web',
        expoRouterVersion: '58.0.35',
      },
    });

    await materializer.materializeAsync({
      project: createProject(),
      revision: { ...createRevision(), manifest },
    });

    const packageJson = JSON.parse(
      await readFile(join(targetDirectory, 'package.json'), 'utf8'),
    ) as {
      dependencies: Record<string, string>;
    };
    expect(packageJson.dependencies['@ankhorage/runtime']).toBe(
      runtime.dependencies['@ankhorage/runtime'],
    );
    expect(packageJson.dependencies['@ankhorage/zora']).toBe(
      runtime.dependencies['@ankhorage/zora'],
    );
    expect(
      await readFile(join(targetDirectory, 'src/generated/runtimeManifestScreens.tsx'), 'utf8'),
    ).toBe(
      runtime.files.find(
        ({ relativePath }: { readonly relativePath: string }) =>
          relativePath === 'src/generated/runtimeManifestScreens.tsx',
      )?.source ?? '',
    );
    expect(
      await readFile(join(targetDirectory, 'src/generated/runtimeManifestScreens.tsx'), 'utf8'),
    ).toMatch(/createManifestScreen\(["']home["']\)/);
    expect(await readFile(join(targetDirectory, 'src/app/index.tsx'), 'utf8')).toContain(
      "<Redirect href='/home' />",
    );
  });

  test('uses the generated app alias for Runtime screens at every route depth', async () => {
    const parentDirectory = await createDirectoryAsync();
    const targetDirectory = join(parentDirectory, 'generated');
    await mkdir(targetDirectory);
    const materializer = createExpoProjectMaterializer({
      resolveLockfileAsync: stubLockfileAsync,
      targetDirectory,
      template: { category: 'books_reading', slug: 'reader' },
      navigator: {
        bindings: {
          guards: {},
          screens: {},
        },
        platform: 'web',
        expoRouterVersion: '58.0.35',
      },
    });

    await materializer.materializeAsync({
      project: createProject(),
      revision: { ...createRevision(), manifest: createNestedRuntimeScreenManifest() },
    });

    await expectRuntimeScreenImportAsync(targetDirectory, 'home.tsx', 'ManifestScreen0');
    await expectRuntimeScreenImportAsync(
      targetDirectory,
      '(workspace)/insights.tsx',
      'ManifestScreen1',
    );
    await expectRuntimeScreenImportAsync(
      targetDirectory,
      '(workspace)/reports/weekly.tsx',
      'ManifestScreen2',
    );
  });

  test('generates the Worker entry and build scripts outside the public web assets for a Workers environment', async () => {
    const parentDirectory = await createDirectoryAsync();
    const targetDirectory = join(parentDirectory, 'generated');
    await mkdir(targetDirectory);
    const base = createManifest();
    const manifest: AppManifest = {
      ...base,
      infra: {
        ...base.infra,
        environments: {
          ...base.infra.environments,
          production: {
            deployment: {
              runtime: {
                provider: 'workers',
                credentials: { source: 'control-plane', name: 'cloudflare' },
                compatibilityDate: '2026-11-01',
                assets: { directory: 'dist/web' },
                apiRoutes: ['/api/*'],
              },
            },
            auth: {
              provider: 'neon',
              scope: 'global',
              flow: {
                signInRoute: 'sign-in',
                signOutRoute: 'sign-out',
                forgotPasswordRoute: 'forgot-password',
                postSignInRoute: '/',
                unauthorizedRoute: 'sign-in',
              },
              signIn: { identifiers: ['email'] },
              profile: { fields: ['email', 'firstName', 'lastName'] },
            },
          },
        },
        apis: { zefix: createZefixPublicRestApi() },
      },
    };
    const materializer = createExpoProjectMaterializer({
      resolveLockfileAsync: stubLockfileAsync,
      targetDirectory,
      template: { category: 'books_reading', slug: 'reader' },
      targetEnvironment: 'production',
      navigator: {
        bindings: { screens: {}, guards: {} },
        platform: 'web',
        expoRouterVersion: '58.0.35',
      },
    });

    const result = await materializer.materializeAsync({
      project: createProject(),
      revision: { ...createRevision(), manifest },
    });

    expect(result.files).toContain('src/worker/index.ts');
    const entry = await readFile(join(targetDirectory, 'src/worker/index.ts'), 'utf8');
    expect(entry).toContain("createTrustedZefixWorkerEntry } from '@ankhorage/projects/worker'");
    expect(entry).toContain("environment: 'production'");
    expect(entry).toContain("    'company.search': 'company.search',");
    expect(entry).toContain("    'legal-form.list': 'legal-form.list',");
    expect(entry).not.toContain('ZEFIX_CREDENTIALS: ');
    const packageJson = JSON.parse(
      await readFile(join(targetDirectory, 'package.json'), 'utf8'),
    ) as {
      dependencies: Record<string, string>;
      scripts: Record<string, string>;
    };
    expect(packageJson.scripts['build:web']).toBe(
      'EXPO_PUBLIC_NEON_AUTH_URL="$NEON_AUTH_BASE_URL" expo export --platform web --output-dir dist/web',
    );
    expect(packageJson.scripts['build:worker']).toContain('--outfile dist/worker/index.js');
    expect(packageJson.scripts['build:worker']).toContain('src/worker/index.ts');
    expect(Object.keys(packageJson.dependencies)).toEqual(
      expect.arrayContaining([
        '@ankhorage/auth-neon',
        '@ankhorage/db-postgres',
        '@ankhorage/projects',
      ]),
    );
    expect(result.files.some((file) => file.startsWith('dist/'))).toBe(false);
  });

  test('materializes the current Acquisition production revision through the Workers boundary', async () => {
    const parentDirectory = await createDirectoryAsync();
    const targetDirectory = join(parentDirectory, 'generated');
    const manifest = createTemplateArtifact({
      category: 'business_productivity',
      slug: 'acquisition',
    }).manifest;
    await mkdir(targetDirectory);
    const materializer = createExpoProjectMaterializer({
      resolveLockfileAsync: stubLockfileAsync,
      targetDirectory,
      template: { category: 'business_productivity', slug: 'acquisition' },
      targetEnvironment: 'production',
      navigator: {
        bindings: { screens: {}, guards: {} },
        platform: 'web',
        expoRouterVersion: '58.0.35',
      },
    });

    const result = await materializer.materializeAsync({
      project: createProject({ category: 'business_productivity', slug: 'acquisition' }),
      revision: { ...createRevision(), manifest },
    });

    expect(manifest.infra.environments.production?.auth?.provider).toBe('neon');
    expect(manifest.infra.environments.production?.database?.provider).toBe('neon');
    expect(manifest.infra.environments.production?.deployment.runtime.provider).toBe('workers');
    expect(JSON.stringify(manifest)).not.toContain('supabase');
    expect(JSON.stringify(manifest)).not.toContain('vault');
    expect(manifest.navigator.routes.some((route) => route.path === '/sign-in')).toBe(true);
    expect(result.files).toContain('src/worker/index.ts');
    const entry = await readFile(join(targetDirectory, 'src/worker/index.ts'), 'utf8');
    expect(entry).toContain('createNeonServerCallerAuthenticationPort');
    expect(entry).toContain('createNeonPostgresRequestBudget');
    expect(entry).not.toContain('ZEFIX_CREDENTIALS: ');
    const packageJson = JSON.parse(
      await readFile(join(targetDirectory, 'package.json'), 'utf8'),
    ) as { scripts: Record<string, string> };
    expect(packageJson.scripts['build:web']).toContain('--output-dir dist/web');
    expect(packageJson.scripts['build:worker']).toContain('--outfile dist/worker/index.js');
    expect(await readFile(join(targetDirectory, 'src/ankh.manifest.ts'), 'utf8')).toContain(
      'export default JSON.parse(',
    );
  });

  test('generates a static-only Worker without Zefix when the target environment runs on Workers', async () => {
    const parentDirectory = await createDirectoryAsync();
    const targetDirectory = join(parentDirectory, 'generated');
    await mkdir(targetDirectory);
    const base = createManifest();
    const manifest: AppManifest = {
      ...base,
      infra: {
        ...base.infra,
        environments: {
          local: base.infra.environments.local,
          production: {
            deployment: {
              runtime: {
                provider: 'workers',
                credentials: { source: 'control-plane', name: 'cloudflare' },
                compatibilityDate: '2026-11-01',
                assets: { directory: 'dist/web' },
                apiRoutes: ['/api/*'],
              },
            },
          },
        },
      },
    };
    const materializer = createExpoProjectMaterializer({
      resolveLockfileAsync: stubLockfileAsync,
      targetDirectory,
      template: { category: 'books_reading', slug: 'reader' },
      targetEnvironment: 'production',
      navigator: {
        bindings: { screens: {}, guards: {} },
        platform: 'web',
        expoRouterVersion: '58.0.35',
      },
    });

    const result = await materializer.materializeAsync({
      project: createProject(),
      revision: { ...createRevision(), manifest },
    });

    const entry = await readFile(join(targetDirectory, 'src/worker/index.ts'), 'utf8');
    expect(entry).not.toContain('zefix');
    expect(entry).not.toContain('@ankhorage/');
    const packageJson = JSON.parse(
      await readFile(join(targetDirectory, 'package.json'), 'utf8'),
    ) as { dependencies: Record<string, string> };
    expect(Object.keys(packageJson.dependencies)).not.toContain('@ankhorage/auth-neon');
    expect(result.files).toContain('src/worker/index.ts');
  });

  test('generates no Worker when the target environment does not run on Workers', async () => {
    const parentDirectory = await createDirectoryAsync();
    const targetDirectory = join(parentDirectory, 'generated');
    await mkdir(targetDirectory);
    const base = createManifest();
    const manifest: AppManifest = {
      ...base,
      infra: {
        ...base.infra,
        environments: {
          ...base.infra.environments,
          production: {
            deployment: {
              runtime: {
                provider: 'workers',
                credentials: { source: 'control-plane', name: 'cloudflare' },
                compatibilityDate: '2026-11-01',
                assets: { directory: 'dist/web' },
                apiRoutes: ['/api/*'],
              },
            },
          },
        },
      },
    };
    const materializer = createExpoProjectMaterializer({
      resolveLockfileAsync: stubLockfileAsync,
      targetDirectory,
      template: { category: 'books_reading', slug: 'reader' },
      targetEnvironment: 'local',
      navigator: {
        bindings: { screens: {}, guards: {} },
        platform: 'web',
        expoRouterVersion: '58.0.35',
      },
    });

    const result = await materializer.materializeAsync({
      project: createProject(),
      revision: { ...createRevision(), manifest },
    });

    expect(result.files).not.toContain('src/worker/index.ts');
  });

  test('rejects a caller binding that replaces a Runtime-owned manifest screen', async () => {
    const parentDirectory = await createDirectoryAsync();
    const targetDirectory = join(parentDirectory, 'generated');
    await mkdir(targetDirectory);
    const materializer = createExpoProjectMaterializer({
      resolveLockfileAsync: stubLockfileAsync,
      targetDirectory,
      template: { category: 'books_reading', slug: 'reader' },
      navigator: {
        bindings: {
          guards: {},
          screens: { home: { module: '../caller/Home', exportName: 'Home' } },
        },
        platform: 'web',
        expoRouterVersion: '58.0.35',
      },
    });

    await expect(
      materializer.materializeAsync({
        project: createProject(),
        revision: { ...createRevision(), manifest: createRuntimeScreenManifest() },
      }),
    ).rejects.toThrow("Navigator binding conflicts with generated Runtime screen 'home'.");
  });

  test('generates the loopback Social Manager server only for a declared Social Manager API', async () => {
    const parentDirectory = await createDirectoryAsync();
    const targetDirectory = join(parentDirectory, 'generated');
    await mkdir(targetDirectory);
    const materializer = createExpoProjectMaterializer({
      resolveLockfileAsync: stubLockfileAsync,
      targetDirectory,
      targetEnvironment: 'local',
      template: { category: 'books_reading', slug: 'reader' },
      navigator: {
        bindings: { screens: {}, guards: {} },
        platform: 'web',
        expoRouterVersion: '58.0.35',
      },
    });

    const manifest = createSocialManagerManifest('declared-social-manager-api');
    const result = await materializer.materializeAsync({
      project: createProject(),
      revision: { ...createRevision(), manifest },
    });

    expect(result.files).toContain('src/server/socialManager.ts');
    const packageJson = JSON.parse(
      await readFile(join(targetDirectory, 'package.json'), 'utf8'),
    ) as { dependencies: Record<string, string>; scripts: Record<string, string> };
    expect(packageJson.dependencies['@ankhorage/projects']).toMatch(/^\^2\.\d+\.\d+$/u);
    expect(packageJson.scripts['social-manager:server']).toBe('bun src/server/socialManager.ts');
    expect(await readFile(join(targetDirectory, 'src/server/socialManager.ts'), 'utf8')).toContain(
      "hostname: '127.0.0.1'",
    );
    expect(
      await readFile(join(targetDirectory, 'src/generated/runtimeShell.tsx'), 'utf8'),
    ).toContain(
      'target: {"apiId":"declared-social-manager-api","operationId":"projects.social.publications.invalidation"}',
    );
  });

  test('generates a production Social Manager host from server-only inputs', async () => {
    const parentDirectory = await createDirectoryAsync();
    const targetDirectory = join(parentDirectory, 'generated');
    await mkdir(targetDirectory);
    const materializer = createExpoProjectMaterializer({
      resolveLockfileAsync: stubLockfileAsync,
      targetDirectory,
      targetEnvironment: 'production',
      socialManagerProductionServer: {
        environment: 'production',
        inputModuleSpecifier: './socialManagerProductionInput',
        inputModuleSource: {
          relativePath: 'src/server/socialManagerProductionInput.ts',
          source:
            'export const createSocialManagerProductionServerInput = () => { throw new Error("Configure server-only production inputs."); };',
        },
      },
      template: { category: 'books_reading', slug: 'reader' },
      navigator: {
        bindings: { screens: {}, guards: {} },
        platform: 'web',
        expoRouterVersion: '58.0.35',
      },
    });
    const socialManifest = createSocialManagerManifest();
    const result = await materializer.materializeAsync({
      project: createProject(),
      revision: {
        ...createRevision(),
        manifest: {
          ...socialManifest,
          infra: {
            ...socialManifest.infra,
            environments: {
              ...socialManifest.infra.environments,
              production: socialManifest.infra.environments.local!,
            },
          },
        },
      },
    });
    expect(result.files).toContain('src/server/socialManagerProductionInput.ts');
    const source = await readFile(join(targetDirectory, 'src/server/socialManager.ts'), 'utf8');
    expect(source).toContain(
      'createTrustedSocialManagerProductionHost({ ...input.host, definition })',
    );
    expect(source).toContain('await host.registerFastifyAsync(server)');
    expect(source).toContain('await worker.stop()');
    expect(source).not.toContain('SOCIAL_MANAGER_DEVELOPMENT_TOKEN');
    const packageJson = JSON.parse(
      await readFile(join(targetDirectory, 'package.json'), 'utf8'),
    ) as { dependencies: Record<string, string> };
    expect(packageJson.dependencies['@ankhorage/api-fastify']).toMatch(/^\^0\.\d+\.\d+$/u);
    expect(packageJson.dependencies['@ankhorage/projects']).toBe('^2.16.0');
  });

  test('materializes an authenticated Social Manager host from scoped policy and Infra outputs', async () => {
    const parentDirectory = await createDirectoryAsync();
    const targetDirectory = join(parentDirectory, 'generated');
    await mkdir(targetDirectory);
    const manifest = createAuthenticatedSocialManagerManifest();
    const input = createDeclarativeHostInput();
    const materializer = createExpoProjectMaterializer({
      resolveLockfileAsync: stubLockfileAsync,
      targetDirectory,
      targetEnvironment: 'local',
      socialManagerDeclarativeHost: input,
      navigator: {
        bindings: { screens: {}, guards: {} },
        platform: 'web',
        expoRouterVersion: '58.0.35',
      },
    });
    const result = await materializer.materializeAsync({
      project: createProject(),
      revision: { ...createRevision(), manifest },
    });
    expect(result.files).toContain('src/server/socialManager.ts');
    expect(result.files).not.toContain('src/server/socialManagerProductionInput.ts');
    const source = await readFile(join(targetDirectory, 'src/server/socialManager.ts'), 'utf8');
    expect(source).toContain('createTrustedSocialManagerDeclarativeServerAsync');
    expect(source).toContain('await server.listenAsync()');
    expect(source).toContain('await server.closeAsync()');
    expect(source).toContain('https://supabase.example.test');
    expect(source).toContain('sqlConnectionReference');
    expect(source).not.toContain('SOCIAL_MANAGER_DEVELOPMENT_TOKEN');
    const packageJson = JSON.parse(
      await readFile(join(targetDirectory, 'package.json'), 'utf8'),
    ) as {
      dependencies: Record<string, string>;
    };
    expect(packageJson.dependencies['@ankhorage/projects']).toMatch(/^\^2\.\d+\.\d+$/u);
  });

  test('rejects mismatched declarative scope and missing canonical auth outputs before writing', async () => {
    const parentDirectory = await createDirectoryAsync();
    const targetDirectory = join(parentDirectory, 'generated');
    await mkdir(targetDirectory);
    const manifest = createAuthenticatedSocialManagerManifest();
    const input = createDeclarativeHostInput();
    const materializeAsync = (
      configured: SocialManagerDeclarativeHostMaterialization,
      targetManifest = manifest,
    ) =>
      createExpoProjectMaterializer({
        resolveLockfileAsync: stubLockfileAsync,
        targetDirectory,
        targetEnvironment: 'local',
        socialManagerDeclarativeHost: configured,
        navigator: {
          bindings: { screens: {}, guards: {} },
          platform: 'web',
          expoRouterVersion: '58.0.35',
        },
      }).materializeAsync({
        project: createProject(),
        revision: { ...createRevision(), manifest: targetManifest },
      });
    await expect(materializeAsync(input, createSocialManagerManifest())).rejects.toThrow(
      'local environment',
    );
    await expect(
      materializeAsync({ ...input, policy: { ...input.policy, projectId: 'other' } }),
    ).rejects.toThrow('scope');
    await expect(
      materializeAsync({ ...input, infraLedger: { ...input.infraLedger, outputs: [] } }),
    ).rejects.toThrow('Supabase url output');
    await expect(
      materializeAsync({ ...input, policy: { ...input.policy, dataDirectory: './local-only' } }),
    ).rejects.toThrow('scope');
    await expect(
      materializeAsync({
        ...input,
        policy: {
          ...input.policy,
          sqlConnectionReference: {
            ...input.policy.sqlConnectionReference,
            environment: 'production',
          },
        },
      }),
    ).rejects.toThrow('scope');
    await expect(
      materializeAsync({
        ...input,
        policy: {
          ...input.policy,
          grants: [
            { subject: 'verified-subject', operations: ['projects.social.connections.start'] },
          ],
        },
      }),
    ).rejects.toThrow('scope');
    expect(await readdir(targetDirectory)).toEqual([]);
  });

  test('uses the trusted host for a local Social Manager target with Auth', async () => {
    const parentDirectory = await createDirectoryAsync();
    const targetDirectory = join(parentDirectory, 'generated');
    await mkdir(targetDirectory);
    const manifest = createSocialManagerManifest();
    const local = manifest.infra.environments.local!;
    const authenticatedManifest: AppManifest = {
      ...manifest,
      infra: {
        ...manifest.infra,
        environments: {
          ...manifest.infra.environments,
          local: { ...local, auth: { provider: 'neon', scope: 'global' } },
        },
      },
    };
    const options = {
      resolveLockfileAsync: stubLockfileAsync,
      targetDirectory,
      targetEnvironment: 'local',
      template: { category: 'books_reading' as const, slug: 'reader' },
      navigator: {
        bindings: { screens: {}, guards: {} },
        platform: 'web' as const,
        expoRouterVersion: '58.0.35',
      },
    };
    const materializeAsync = (socialManagerProductionServer?: {
      environment: string;
      inputModuleSpecifier: string;
      inputModuleSource: { relativePath: string; source: string };
    }) =>
      createExpoProjectMaterializer({
        ...options,
        ...(socialManagerProductionServer === undefined ? {} : { socialManagerProductionServer }),
      }).materializeAsync({
        project: createProject(),
        revision: { ...createRevision(), manifest: authenticatedManifest },
      });

    await expect(materializeAsync()).rejects.toThrow(
      "Social Manager production inputs are required for target environment 'local'.",
    );
    expect(await readdir(targetDirectory)).toEqual([]);
    await expect(
      materializeAsync({
        environment: 'production',
        inputModuleSpecifier: './socialManagerProductionInput',
        inputModuleSource: {
          relativePath: 'src/server/socialManagerProductionInput.ts',
          source: 'export {};',
        },
      }),
    ).rejects.toThrow(
      "Social Manager production inputs are required for target environment 'local'.",
    );
    const result = await materializeAsync({
      environment: 'local',
      inputModuleSpecifier: './socialManagerProductionInput',
      inputModuleSource: {
        relativePath: 'src/server/socialManagerProductionInput.ts',
        source:
          'export const createSocialManagerProductionServerInput = () => { throw new Error("Configure server-only inputs."); };',
      },
    });
    expect(result.files).toContain('src/server/socialManagerProductionInput.ts');
    const source = await readFile(join(targetDirectory, 'src/server/socialManager.ts'), 'utf8');
    expect(source).toContain('createTrustedSocialManagerProductionHost');
    expect(source).toContain('await host.registerFastifyAsync(server)');
    expect(source).toContain('await worker.stop()');
    expect(source).not.toContain('SOCIAL_MANAGER_DEVELOPMENT_TOKEN');
    const packageJson = JSON.parse(
      await readFile(join(targetDirectory, 'package.json'), 'utf8'),
    ) as {
      dependencies: Record<string, string>;
    };
    expect(packageJson.dependencies['@ankhorage/api-fastify']).toBe('^0.5.1');
  });

  test('rejects missing production Social Manager inputs before writing files', async () => {
    const parentDirectory = await createDirectoryAsync();
    const targetDirectory = join(parentDirectory, 'generated');
    await mkdir(targetDirectory);
    const materializer = createExpoProjectMaterializer({
      resolveLockfileAsync: stubLockfileAsync,
      targetDirectory,
      targetEnvironment: 'production',
      template: { category: 'books_reading', slug: 'reader' },
      navigator: {
        bindings: { screens: {}, guards: {} },
        platform: 'web',
        expoRouterVersion: '58.0.35',
      },
    });
    await expect(
      materializer.materializeAsync({
        project: createProject(),
        revision: { ...createRevision(), manifest: createSocialManagerManifest() },
      }),
    ).rejects.toThrow(
      "Social Manager production inputs are required for target environment 'production'.",
    );
    expect(await readdir(targetDirectory)).toEqual([]);
  });

  test('materializes the canonical trusted UWM host only from the complete Projects requirement set', async () => {
    const parentDirectory = await createDirectoryAsync();
    const targetDirectory = join(parentDirectory, 'generated');
    await mkdir(targetDirectory);
    const manifest: AppManifest = {
      ...createManifest(),
      infra: {
        ...createManifest().infra,
        apis: {
          'urban-water-monitor': {
            id: 'urban-water-monitor',
            origin: 'internal',
            protocol: 'rest',
            basePath: '/api/urban-water-monitor',
            endpoints: {},
          },
        },
      },
      requires: {
        capabilities: uwmCapabilityRequirements.map((capability) => ({
          capability,
          provider: { packageName: '@ankhorage/projects' },
        })),
      },
    };
    const materializer = createExpoProjectMaterializer({
      resolveLockfileAsync: stubLockfileAsync,
      targetDirectory,
      targetEnvironment: 'local',
      trustedUwmHost: {
        environment: 'local',
        inputModuleSpecifier: './trustedUwmHostInput',
        inputModuleSource: {
          relativePath: 'src/server/trustedUwmHostInput.ts',
          source:
            "export const createTrustedUwmHostInput = () => { throw new Error('configured by deployment'); };\n",
        },
      },
      template: { category: 'books_reading', slug: 'reader' },
      navigator: {
        bindings: { screens: {}, guards: {} },
        platform: 'web',
        expoRouterVersion: '58.0.35',
      },
    });

    const result = await materializer.materializeAsync({
      project: createProject(),
      revision: { ...createRevision(), manifest },
    });

    expect(result.files).toContain('src/server/uwm.ts');
    expect(result.files).toContain('src/server/trustedUwmHostInput.ts');
    const generatedManifest = await readFile(join(targetDirectory, 'src/ankh.manifest.ts'), 'utf8');
    for (const { id } of Object.values(UWM_HOST_OPERATIONS)) {
      expect(generatedManifest).toContain(id);
    }
    expect(generatedManifest).toContain('invalid_source_selection');
    expect(generatedManifest).toContain('rejectedRows');
    expect(generatedManifest).toContain('/sources/retrieve');
    expect(generatedManifest).toContain('/context');
    expect(JSON.stringify(manifest)).not.toContain('uwm_host');
    expect(await readFile(join(targetDirectory, 'src/server/uwm.ts'), 'utf8')).toContain(
      "createTrustedUwmHostInput } from './trustedUwmHostInput'",
    );
    expect(await readFile(join(targetDirectory, 'src/server/uwm.ts'), 'utf8')).toContain(
      "targetEnvironment: 'local'",
    );
    const packageJson = JSON.parse(
      await readFile(join(targetDirectory, 'package.json'), 'utf8'),
    ) as { dependencies: Record<string, string> };
    expect(packageJson.dependencies['@ankhorage/projects']).toMatch(/^\^2\.\d+\.\d+$/u);
  });

  test('requires the Projects provider for each declared optional UWM capability', async () => {
    const parentDirectory = await createDirectoryAsync();
    const targetDirectory = join(parentDirectory, 'generated');
    await mkdir(targetDirectory);
    const manifest: AppManifest = {
      ...createManifest(),
      requires: {
        capabilities: [
          ...uwmCapabilityRequirements.map((capability) => ({
            capability,
            provider: { packageName: '@ankhorage/projects' },
          })),
          {
            capability: 'projects.uwm.scenarios.calculate',
            provider: { packageName: '@ankhorage/templates' },
          },
        ],
      },
    };
    const materializer = createExpoProjectMaterializer({
      resolveLockfileAsync: stubLockfileAsync,
      targetDirectory,
      targetEnvironment: 'local',
      trustedUwmHost: {
        environment: 'local',
        inputModuleSpecifier: './trustedUwmHostInput',
        inputModuleSource: {
          relativePath: 'src/server/trustedUwmHostInput.ts',
          source: 'export const createTrustedUwmHostInput = () => undefined;\n',
        },
      },
      template: { category: 'books_reading', slug: 'reader' },
      navigator: {
        bindings: { screens: {}, guards: {} },
        platform: 'web',
        expoRouterVersion: '58.0.35',
      },
    });

    await expect(
      materializer.materializeAsync({
        project: createProject(),
        revision: { ...createRevision(), manifest },
      }),
    ).rejects.toThrow('Trusted UWM host capabilities must be provided by @ankhorage/projects.');
  });

  test('fails closed when a declared trusted UWM host has no server-only inputs', async () => {
    const parentDirectory = await createDirectoryAsync();
    const targetDirectory = join(parentDirectory, 'generated');
    await mkdir(targetDirectory);
    const manifest: AppManifest = {
      ...createManifest(),
      requires: {
        capabilities: uwmCapabilityRequirements.map((capability) => ({
          capability,
          provider: { packageName: '@ankhorage/projects' },
        })),
      },
    };
    const materializer = createExpoProjectMaterializer({
      resolveLockfileAsync: stubLockfileAsync,
      targetDirectory,
      targetEnvironment: 'local',
      template: { category: 'books_reading', slug: 'reader' },
      navigator: {
        bindings: { screens: {}, guards: {} },
        platform: 'web',
        expoRouterVersion: '58.0.35',
      },
    });

    await expect(
      materializer.materializeAsync({
        project: createProject(),
        revision: { ...createRevision(), manifest },
      }),
    ).rejects.toThrow("Trusted UWM host inputs are required for target environment 'local'.");
  });
});

describe('materializePlainExpoAppAsync', () => {
  test('materializes the complete Runtime-owned universal Expo starter without ZORA or Surface', async () => {
    const parentDirectory = await createDirectoryAsync();
    const targetDirectory = join(parentDirectory, 'generated');
    await mkdir(targetDirectory);

    const result = await materializePlainExpoAppAsync({
      targetDirectory,
      project: { name: 'Plain Expo App', slug: 'plain-expo-app', version: '1.2.3' },
    });

    expect(result).toEqual({
      targetDirectory: await realpath(targetDirectory),
      files: ['package.json', 'app.config.ts', 'tsconfig.json', 'expo-env.d.ts', 'app/index.tsx'],
    });
    const packageSource = await readFile(join(targetDirectory, 'package.json'), 'utf8');
    const screenSource = await readFile(join(targetDirectory, 'app/index.tsx'), 'utf8');
    expect(packageSource).not.toContain('@ankhorage/zora');
    expect(packageSource).not.toContain('@ankhorage/surface');
    expect(screenSource).not.toContain('@ankhorage/');
  });

  test('refuses a nonempty plain Expo target without overwriting its contents', async () => {
    const parentDirectory = await createDirectoryAsync();
    const targetDirectory = join(parentDirectory, 'generated');
    await mkdir(targetDirectory);
    await writeFile(join(targetDirectory, 'keep.txt'), 'keep');

    await expect(
      materializePlainExpoAppAsync({
        targetDirectory,
        project: { name: 'Plain Expo App', slug: 'plain-expo-app', version: '1.2.3' },
      }),
    ).rejects.toThrow('Materialization target must be empty');
    expect(await readFile(join(targetDirectory, 'keep.txt'), 'utf8')).toBe('keep');
  });
});

/*** Create the smallest persisted Project that owns the immutable revision used in this composition test. */
function createProject(
  selection: ProjectTemplateSelection = {
    category: 'books_reading',
    slug: 'reader',
  },
): Project {
  const template = {
    ...selection,
    selector: `${selection.category}/${selection.slug}`,
  };
  return {
    id: 'reader-project',
    name: 'Reader project',
    createdAt: '2026-11-25T00:00:00.000Z',
    updatedAt: '2026-11-25T00:00:00.000Z',
    manifest: { draft: null, revisions: [] },
    template,
  };
}

/*** Create a legacy Project record whose absence of provenance must never select a template. */
function createLegacyProject(): Project {
  return {
    id: 'legacy-project',
    name: 'Legacy project',
    createdAt: '2026-11-25T00:00:00.000Z',
    updatedAt: '2026-11-25T00:00:00.000Z',
    manifest: { draft: null, revisions: [] },
  };
}

/*** Create a minimal published AppManifest revision accepted by every composed owner API. */
function createRevision(): ProjectManifestRevision {
  return {
    id: 'revision-1',
    savedAt: '2026-11-25T00:00:00.000Z',
    manifest: createManifest(),
  };
}

/*** Create a stack-only manifest so Navigator emits the owner-owned Expo Router entry layout. */
function createManifest(): AppManifest {
  return {
    metadata: {
      name: 'Reader',
      slug: 'reader',
      version: '1.0.0',
      category: 'books_reading',
      themeId: 'default',
    },
    themes: {
      default: {
        id: 'default',
        name: 'Default',
        light: { primaryColor: '#3366ff', harmony: 'analogous' },
        dark: { primaryColor: '#6699ff', harmony: 'analogous' },
      },
    },
    activeThemeId: 'default',
    infra: {
      environments: {
        local: {
          deployment: { compute: { provider: 'local' }, runtime: { provider: 'minikube' } },
          database: { provider: 'supabase', tier: 'dev' },
          objectStorage: { provider: 'supabase', buckets: { media: true } },
          networking: { domain: 'reader.test' },
        },
      },
      apis: {},
      modules: {},
    },
    navigator: { type: 'stack', routes: [] },
    screens: {},
    settings: { localization: { defaultLocale: 'en', locales: ['en'] } },
  };
}

/*** Create a manifest whose routed screen is owned by the published Expo Runtime source generator. */
function createRuntimeScreenManifest(): AppManifest {
  return {
    ...createManifest(),
    navigator: {
      type: 'stack',
      initialRouteName: 'home',
      routes: [{ name: 'home', path: '/home', screenId: 'home' }],
    },
    screens: {
      home: { id: 'home', name: 'Home', root: { id: 'home-root', type: 'Screen' } },
    },
  };
}

/*** Create Runtime-owned screen routes spanning root, group, and nested Expo Router paths. */
function createNestedRuntimeScreenManifest(): AppManifest {
  return {
    ...createManifest(),
    navigator: {
      type: 'stack',
      initialRouteName: 'home',
      routes: [
        { name: 'home', path: '/home', screenId: 'home' },
        {
          name: '(workspace)',
          navigator: {
            type: 'stack',
            initialRouteName: 'insights',
            routes: [
              { name: 'insights', path: '/insights', screenId: 'insights' },
              {
                name: 'reports',
                navigator: {
                  type: 'stack',
                  initialRouteName: 'weekly',
                  routes: [{ name: 'weekly', path: '/weekly', screenId: 'weekly' }],
                },
              },
            ],
          },
        },
      ],
    },
    screens: {
      home: { id: 'home', name: 'Home', root: { id: 'home-root', type: 'Screen' } },
      insights: { id: 'insights', name: 'Insights', root: { id: 'insights-root', type: 'Screen' } },
      weekly: { id: 'weekly', name: 'Weekly', root: { id: 'weekly-root', type: 'Screen' } },
    },
  };
}

/*** Assert one generated route re-exports its Runtime screen through the generated app alias. */
async function expectRuntimeScreenImportAsync(
  targetDirectory: string,
  relativePath: string,
  exportName: string,
): Promise<void> {
  expect(await readFile(join(targetDirectory, 'src/app', relativePath), 'utf8')).toBe(
    `export { ${exportName} as default } from '@/generated/runtimeManifestScreens';\n`,
  );
}

/*** Declare a Social Manager capability through its manifest API contract rather than template identity. */
function createSocialManagerManifest(apiId = 'social-manager'): AppManifest {
  return {
    ...createManifest(),
    infra: {
      ...createManifest().infra,
      apis: {
        socialManager: {
          id: apiId,
          origin: 'internal',
          protocol: 'rest',
          basePath: '/internal/social',
          endpoints: {
            drafts: {
              id: 'drafts',
              kind: 'http',
              operations: {
                'projects.social.drafts.list': {
                  id: 'projects.social.drafts.list',
                  protocol: 'http',
                  intent: 'read',
                  method: 'GET',
                },
              },
            },
          },
          handlers: {
            drafts: {
              operationId: 'projects.social.drafts.list',
              capability: 'projects.social.drafts.list',
            },
          },
        },
      },
    },
  };
}

/*** Bind the declared Social Manager API to the Supabase authenticated local environment. */
function createAuthenticatedSocialManagerManifest(): AppManifest {
  const manifest = createSocialManagerManifest();
  return {
    ...manifest,
    infra: {
      ...manifest.infra,
      environments: {
        ...manifest.infra.environments,
        local: {
          ...manifest.infra.environments.local,
          auth: { provider: 'supabase', scope: 'global' },
        },
      },
    },
  };
}

/*** Supply canonical public service outputs and an unresolved privileged SQL reference. */
function createDeclarativeHostInput(): SocialManagerDeclarativeHostMaterialization {
  const owner = {
    adapter: 'supabase',
    environment: 'local',
    projectId: 'reader-project',
    resourceId: 'runtime',
  } as const;
  const infraLedger = {
    schemaVersion: 1,
    projectId: 'reader-project',
    environment: 'local',
    targets: [],
    resources: [],
    artifacts: [],
    outputs: [
      { owner, name: 'url', visibility: 'public', value: 'https://supabase.example.test' },
      { owner, name: 'anonKey', visibility: 'public', value: 'public-anon-key' },
    ],
  } as const satisfies InfraLedger;
  return {
    infraLedger,
    policy: {
      environment: 'local',
      projectId: 'reader-project',
      tenantId: 'tenant-1',
      grants: [{ subject: 'verified-subject', operations: ['projects.social.drafts.list'] }],
      dataDirectory: '/mounted/social-manager',
      hostname: '127.0.0.1',
      port: 4310,
      rateLimit: { maximum: 10, windowMilliseconds: 60_000 },
      sqlConnectionReference: {
        source: 'secret-store',
        projectId: 'reader-project',
        environment: 'local',
        ref: 'operator-supplied-sql',
        key: 'url',
      },
    },
  };
}

/*** Create and retain a temporary parent whose child is the caller-owned materialization target. */
async function createDirectoryAsync(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'ankhorage-projects-expo-'));
  directories.push(directory);
  return directory;
}
