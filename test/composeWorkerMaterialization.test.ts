import { describe, expect, test } from 'bun:test';

import { createLindasZefixOpenDataApi } from '@ankhorage/data-sources';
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

describe('applyWorkerMaterialization with declared database operations', () => {
  test('composes declared database operations through the configured Postgres provider boundary', () => {
    const result = applyWorkerMaterialization(
      onWorkers(createDatabaseApiManifest()),
      'project-1',
      '{"dependencies":{}}',
      'production',
    );

    const source = result.files[0]?.source ?? '';
    expect(source).toContain(
      "import { createNeonPostgresAdapter, createNeonPostgresRequestBudget } from '@ankhorage/db-postgres';",
    );
    expect(source).toContain('database: {');
    expect(source).toContain('    apis: [\n      {');
    expect(source).toContain('    dataSources: {\n      "main": {');
    expect(source).toContain('"notes.create"');
    expect(source).not.toContain('notes.custom');
    expect(source).toContain('"collections"');
    expect(source).toContain(
      "createAdapter: (env) => createNeonPostgresAdapter({ connectionString: env.DATABASE_URL ?? '' })",
    );
    expect(source).toContain('createNeonServerCallerAuthenticationPort');
    expect(source).toContain("createTrustedZefixWorkerEntry } from '@ankhorage/projects/worker'");
    const packageJson = JSON.parse(result.packageSource) as {
      dependencies: Record<string, string>;
    };
    expect(packageJson.dependencies['@ankhorage/db-postgres']).toMatch(/^\^0\.3\.\d+$/u);
    expect(packageJson.dependencies['@ankhorage/projects']).toMatch(/^\^1\.\d+\.\d+$/u);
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

  test('keeps the static-only Worker when no operation is declared', () => {
    const manifest = createDatabaseApiManifest();
    const result = applyWorkerMaterialization(
      onWorkers({ ...manifest, infra: { ...manifest.infra, apis: {} } }),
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
});
