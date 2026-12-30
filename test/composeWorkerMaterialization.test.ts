import type { InfraEnvironmentSpec } from '@ankhorage/contracts/infra';
import { describe, expect, test } from 'bun:test';

import { createLindasZefixOpenDataApi, createZefixPublicRestApi } from '@ankhorage/data-sources';
import { applyWorkerMaterialization } from '../src/features/worker-materialization/composition/composeWorkerMaterialization.js';

import { createDatabaseApiManifest } from './support/createDatabaseApiManifest.js';
import type { AppManifest } from '@ankhorage/contracts';

/*** Declare a Workers production environment on a manifest. */
function onWorkers(manifest: AppManifest): AppManifest {
  return {
    ...manifest,
    infra: {
      ...manifest.infra,
      environments: {
        ...manifest.infra.environments,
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
          database: {
            provider: 'neon',
            project: {
              credentials: { source: 'control-plane', name: 'neon' },
              name: 'notes',
              regionId: 'aws-eu-central-1',
            },
          },
        },
      },
    },
  };
}

/** Select an existing Cognito User Pool without adding a server authentication implementation. */
function withCognito(manifest: AppManifest): AppManifest {
  const production = manifest.infra.environments.production!;
  return {
    ...manifest,
    infra: {
      ...manifest.infra,
      environments: {
        ...manifest.infra.environments,
        production: {
          ...production,
          auth: {
            provider: 'cognito',
            clientId: 'public-client-id',
            region: 'eu-central-1',
            userPoolId: 'eu-central-1_example',
          },
        },
      },
    },
  };
}

describe('applyWorkerMaterialization with declared database operations', () => {
  test('composes declared database operations through the configured Postgres provider boundary', () => {
    const result = applyWorkerMaterialization(
      onWorkers(createDatabaseApiManifest()),
      'project-1',
      JSON.stringify({
        dependencies: {},
        devDependencies: { typescript: '~6.0.3', '@types/bun': '^1.4.5' },
        main: 'expo-router/entry',
        name: 'example',
        packageManager: 'bun@1.4.5',
        scripts: { lint: 'ankhorage-eslint .', format: 'ankhorage-prettier --write .' },
        type: 'module',
        version: '1.0.0',
      }),
      'production',
    );

    const source = result.files[0]?.source ?? '';
    expect(source).toContain(
      "import { createNeonPostgresAdapter, createNeonPostgresRequestBudget } from '@ankhorage/db-postgres';",
    );
    expect(source).toContain("import database from './database.js';");
    expect(source).toContain(
      "import { createTrustedZefixWorkerEntry } from '@ankhorage/projects/worker';\n\nimport database from './database.js';",
    );
    expect(source).toContain('database: {');
    expect(source).toContain('    apis: database.apis,');
    expect(source).toContain('    dataSources: database.dataSources,');
    expect(source).toContain(
      "createAdapter: (env) => createNeonPostgresAdapter({ connectionString: env.DATABASE_URL ?? '' })",
    );
    expect(source).toContain('createNeonServerCallerAuthenticationPort');
    expect(source).toContain("createTrustedZefixWorkerEntry } from '@ankhorage/projects/worker'");
    expect(source.split('\n').length).toBeLessThanOrEqual(300);
    const databaseSource = result.files.find(
      ({ relativePath }) => relativePath === 'src/worker/database.ts',
    )?.source;
    expect(databaseSource).toContain('export default JSON.parse(');
    expect(databaseSource).toContain(
      "as Pick<TrustedZefixWorkerDatabase, 'apis' | 'dataSources'>;",
    );
    expect(databaseSource).toContain('"notes.create"');
    expect(databaseSource).not.toContain('notes.custom');
    expect(databaseSource).toContain('"collections"');
    const packageJson = JSON.parse(result.packageSource) as {
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
      scripts: Record<string, string>;
    };
    expect(packageJson.dependencies['@ankhorage/db-postgres']).toMatch(/^\^0\.4\.\d+$/u);
    expect(packageJson.dependencies['@ankhorage/projects']).toMatch(/^\^2\.\d+\.\d+$/u);
    expect(Object.keys(packageJson.dependencies)).toEqual(
      [...Object.keys(packageJson.dependencies)].sort((left, right) =>
        left.localeCompare(right, undefined, { numeric: true }),
      ),
    );
    expect(Object.keys(packageJson.devDependencies)).toEqual(['@types/bun', 'typescript']);
    expect(Object.keys(packageJson.scripts)).toEqual([
      'build',
      'build:web',
      'build:worker',
      'format',
      'lint',
    ]);
    expect(Object.keys(packageJson)).toEqual([
      'name',
      'version',
      'type',
      'packageManager',
      'main',
      'scripts',
      'dependencies',
      'devDependencies',
    ]);
  });

  test('rejects database operations when the target environment declares another database provider', () => {
    const manifest = onWorkers(createDatabaseApiManifest());
    const production = manifest.infra.environments.production!;
    expect(() =>
      applyWorkerMaterialization(
        {
          ...manifest,
          infra: {
            ...manifest.infra,
            environments: {
              ...manifest.infra.environments,
              production: { ...production, database: { provider: 'supabase', tier: 'prod' } },
            },
          },
        },
        'project-1',
        '{"dependencies":{}}',
        'production',
      ),
    ).toThrow('"supabase"');
  });

  test('rejects Cognito authentication when trusted Worker operations require server composition', () => {
    expect(() =>
      applyWorkerMaterialization(
        withCognito(onWorkers(createDatabaseApiManifest())),
        'project-1',
        '{"dependencies":{}}',
        'production',
      ),
    ).toThrow(
      'Trusted Worker materialization does not support the "cognito" authentication provider.',
    );
  });

  test('keeps the static-only Worker when no operation is declared', () => {
    const manifest = createDatabaseApiManifest();
    const result = applyWorkerMaterialization(
      withCognito(onWorkers({ ...manifest, infra: { ...manifest.infra, apis: {} } })),
      'project-1',
      '{"dependencies":{}}',
      'production',
    );
    expect(result.files[0]?.source).not.toContain('database');
    expect(result.files[0]?.source).toContain('not_found');
    expect(result.files[0]?.source).toContain(
      "      { status: 404, headers: { 'cache-control': 'no-store' } },",
    );
  });

  test('composes only the declared LINDAS discovery operation without a Zefix credential binding', () => {
    const manifest = onWorkers(createDatabaseApiManifest());
    const lindasZefix = createLindasZefixOpenDataApi();
    const result = applyWorkerMaterialization(
      {
        ...manifest,
        infra: {
          ...manifest.infra,
          apis: { [lindasZefix.id]: lindasZefix },
        },
      },
      'project-1',
      '{"dependencies":{}}',
      'production',
    );

    const source = result.files[0]?.source ?? '';
    expect(source).toContain("'company.discover': 'lindas-zefix.company.discover',");
    expect(source).not.toContain('ZEFIX_CREDENTIALS is a Worker secret binding');
  });

  test('orders generated operation keys naturally regardless of declaration order', () => {
    const manifest = onWorkers(createDatabaseApiManifest());
    const lindasZefix = createLindasZefixOpenDataApi();
    const zefix = createZefixPublicRestApi();
    const result = applyWorkerMaterialization(
      {
        ...manifest,
        infra: {
          ...manifest.infra,
          apis: { [zefix.id]: zefix, [lindasZefix.id]: lindasZefix },
        },
      },
      'project-1',
      '{"dependencies":{}}',
      'production',
    );

    expect(result.files[0]?.source).toContain(`operations: {
    'company.discover': 'lindas-zefix.company.discover',
    'company.get-by-uid': 'company.get-by-uid',
    'company.search': 'company.search',
    'legal-form.list': 'legal-form.list',
  },`);
  });
});

describe('applyWorkerMaterialization external request budget', () => {
  const declared = { limit: 30, windowMs: 60_000, minIntervalMs: 2_000, timeoutMs: 15_000 };

  const render = (requestBudget?: InfraEnvironmentSpec['requestBudget']): string => {
    const manifest = onWorkers(createDatabaseApiManifest());
    const production = manifest.infra.environments.production!;
    const result = applyWorkerMaterialization(
      {
        ...manifest,
        infra: {
          ...manifest.infra,
          environments: {
            ...manifest.infra.environments,
            production: {
              ...production,
              ...(requestBudget === undefined ? {} : { requestBudget }),
            },
          },
        },
      },
      manifest.metadata.slug,
      '{"dependencies":{}}',
      'production',
    );
    return result.files[0]?.source ?? '';
  };

  test('renders the request budget that the target environment declares', () => {
    expect(render(declared)).toContain(`      connectionString: env.DATABASE_URL ?? '',
      limit: 30,
      windowMs: 60000,
      minIntervalMs: 2000,
      timeoutMs: 15000,
    }),`);
  });

  test('renders only the declared settings', () => {
    expect(render({ limit: 5 })).toContain('      limit: 5,\n    }),');
  });

  test('keeps the lifetime budget when the environment declares none', () => {
    const source = render();

    expect(source).toContain('      limit: 10,\n    }),');
    expect(source).not.toContain('windowMs');
  });
});
