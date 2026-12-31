import type { AppManifest } from '@ankhorage/contracts';
import { quoteJavaScriptString } from '@ankhorage/utility/string';

import type { SocialManagerDeclarativeHostMaterialization } from '../../../types/socialManagerDeclarativeHost.js';

import { resolveSocialManagerDeclarativeHost } from './resolveSocialManagerDeclarativeHost.js';

/*** Server-only production inputs supplied by the deployment owner for one target environment. */
export interface SocialManagerProductionServerMaterialization {
  readonly environment: string;
  readonly inputModuleSource: Readonly<{ relativePath: string; source: string }>;
  readonly inputModuleSpecifier: string;
}

/*** Generate the environment-specific Social Manager entrypoint from declared internal API capabilities. */
export function createSocialManagerServerFiles(
  manifest: AppManifest,
  environment: string | undefined,
  production: SocialManagerProductionServerMaterialization | undefined,
  projectId?: string,
  declarative?: SocialManagerDeclarativeHostMaterialization,
): Readonly<{
  apiId: string | undefined;
  files: readonly Readonly<{ relativePath: string; source: string }>[];
  production: boolean;
  scaffoldOptions: Readonly<{
    environment?: string;
    operationInvalidationSubscription?: Readonly<{ apiId: string; operationId: string }>;
  }>;
}> {
  const apiId = findSocialManagerApiId(manifest);
  const serverFiles = createServerFiles(
    manifest,
    apiId,
    environment,
    environment === 'local' && manifest.infra.environments.local.auth !== undefined,
    production,
    projectId,
    declarative,
  );
  return {
    apiId,
    files: serverFiles,
    production:
      apiId !== undefined &&
      (environment !== 'local' || production !== undefined || declarative !== undefined),
    scaffoldOptions: {
      ...(environment === undefined ? {} : { environment }),
      ...(apiId === undefined
        ? {}
        : {
            operationInvalidationSubscription: {
              apiId,
              operationId: 'projects.social.publications.invalidation',
            },
          }),
    },
  };
}

/*** Select the local entry or require an exact environment-bound production source. */
function createServerFiles(
  manifest: AppManifest,
  apiId: string | undefined,
  environment: string | undefined,
  authenticated: boolean,
  production: SocialManagerProductionServerMaterialization | undefined,
  projectId: string | undefined,
  declarative: SocialManagerDeclarativeHostMaterialization | undefined,
): readonly Readonly<{ relativePath: string; source: string }>[] {
  if (production && declarative)
    throw new Error('Social Manager host inputs must select one composition.');
  if (apiId === undefined) {
    if (production || declarative)
      throw new Error('Social Manager production inputs require a declared Social Manager API.');
    return [];
  }
  if (environment === 'local' && !authenticated) {
    if (production || declarative)
      throw new Error('Social Manager production inputs cannot target a local environment.');
    return [{ relativePath: 'src/server/socialManager.ts', source: createLocalServerSource() }];
  }
  if (environment === undefined) throw new Error('Social Manager requires a target environment.');
  if (declarative) {
    if (projectId === undefined)
      throw new Error('Social Manager declarative host requires a project identity.');
    const outputs = resolveSocialManagerDeclarativeHost(
      manifest,
      projectId,
      environment,
      declarative,
    );
    return [
      {
        relativePath: 'src/server/socialManager.ts',
        source: createDeclarativeServerSource(projectId, environment, declarative.policy, outputs),
      },
    ];
  }
  return createInjectedProductionFiles(production, environment);
}

/*** Retain the low-level injected production boundary for custom authorized hosts. */
function createInjectedProductionFiles(
  production: SocialManagerProductionServerMaterialization | undefined,
  environment: string,
): readonly Readonly<{ relativePath: string; source: string }>[] {
  if (production?.environment !== environment)
    throw new Error(
      `Social Manager production inputs are required for target environment '${environment}'.`,
    );
  if (
    !production.inputModuleSpecifier.trim() ||
    !production.inputModuleSource.relativePath.trim() ||
    !production.inputModuleSource.source.trim()
  )
    throw new Error('Social Manager production input module source and specifier are required.');
  return [
    production.inputModuleSource,
    {
      relativePath: 'src/server/socialManager.ts',
      source: createProductionServerSource(production.inputModuleSpecifier, environment),
    },
  ];
}

/*** Render one server entry that delegates all trusted composition to the Projects owner. */
function createDeclarativeServerSource(
  projectId: string,
  environment: string,
  policy: SocialManagerDeclarativeHostMaterialization['policy'],
  outputs: Readonly<{ anonKey: string; url: string }>,
): string {
  return `import manifest from '../ankh.manifest';
import { createTrustedSocialManagerDeclarativeServerAsync } from '@ankhorage/projects';

const server = await createTrustedSocialManagerDeclarativeServerAsync({
  manifest,
  projectId: ${quoteJavaScriptString(projectId)},
  targetEnvironment: ${quoteJavaScriptString(environment)},
  policy: ${JSON.stringify(policy)},
  supabase: ${JSON.stringify(outputs)},
});
await server.listenAsync();
const shutdownAsync = async () => { await server.closeAsync(); process.exitCode = 0; };
process.once('SIGINT', shutdownAsync);
process.once('SIGTERM', shutdownAsync);
`;
}

/*** Render the existing loopback development entrypoint. */
function createLocalServerSource(): string {
  return `import manifest from '../ankh.manifest';\nimport { createTrustedSocialManagerLocalServerAsync, findTrustedSocialManagerApiDefinition } from '@ankhorage/projects';\n\nconst definition = findTrustedSocialManagerApiDefinition(manifest);\nif (!definition) throw new Error('Social Manager API declaration is missing.');\nconst token = process.env.SOCIAL_MANAGER_DEVELOPMENT_TOKEN;\nif (!token) throw new Error('SOCIAL_MANAGER_DEVELOPMENT_TOKEN is required.');\nconst server = await createTrustedSocialManagerLocalServerAsync({\n  appId: manifest.metadata.slug,\n  dataDirectory: process.env.SOCIAL_MANAGER_DATA_DIRECTORY ?? '.social-manager-data',\n  definition,\n  development: { enabled: true, hostname: '127.0.0.1', token },\n  scope: { tenantId: 'local', projectId: manifest.metadata.slug, environmentId: 'local' },\n  caller: { tenantId: 'local', projectId: manifest.metadata.slug, environmentId: 'local', actorId: 'local-developer' },\n});\nawait server.listenAsync(Number(process.env.SOCIAL_MANAGER_PORT ?? '4310'));\nconst shutdownAsync = async () => { await server.closeAsync(); process.exitCode = 0; };\nprocess.once('SIGINT', shutdownAsync);\nprocess.once('SIGTERM', shutdownAsync);\n`;
}

/*** Render a production entrypoint with verified server-only inputs and one shared HTTP/worker host. */
function createProductionServerSource(inputModuleSpecifier: string, environment: string): string {
  const specifier = quoteJavaScriptString(inputModuleSpecifier);
  const targetEnvironment = quoteJavaScriptString(environment);
  return `import manifest from '../ankh.manifest';
import { createFastifyApiServer } from '@ankhorage/api-fastify';
import { createTrustedSocialManagerProductionHost, findTrustedSocialManagerApiDefinition, type CreateTrustedSocialManagerProductionHostInput } from '@ankhorage/projects';
import { createSocialManagerProductionServerInput } from ${specifier};

const definition = findTrustedSocialManagerApiDefinition(manifest);
if (!definition) throw new Error('Social Manager API declaration is missing.');
const input: { host: CreateTrustedSocialManagerProductionHostInput; hostname: string; port: number } = createSocialManagerProductionServerInput({ manifest, targetEnvironment: ${targetEnvironment} });
if (input.host.appId !== manifest.metadata.slug || input.host.scope.projectId !== manifest.metadata.slug || input.host.scope.environmentId !== ${targetEnvironment} || !input.hostname.trim() || !Number.isSafeInteger(input.port) || input.port < 1 || input.port > 65535) {
  throw new Error('Social Manager production server inputs are absent or incompatible with this generated deployment.');
}
const host = createTrustedSocialManagerProductionHost({ ...input.host, definition });
const worker = host.startWorkerAsync?.();
if (!worker) throw new Error('Social Manager production host did not expose its Flow worker lifecycle.');
const server = createFastifyApiServer({
  bodyLimit: 4 * Math.ceil((4 * 1024 * 1024) / 3) + 1024,
  routerOptions: { maxParamLength: 135 },
  forceCloseConnections: true,
});
try {
  await host.registerFastifyAsync(server);
  await server.listen({ host: input.hostname, port: input.port });
} catch (error) {
  await worker.stop();
  await server.close();
  throw error;
}
const shutdownAsync = async () => { await worker.stop(); await server.close(); process.exitCode = 0; };
process.once('SIGINT', shutdownAsync);
process.once('SIGTERM', shutdownAsync);
`;
}

/*** Detect only manifest-bound internal Social Manager operations; template identity is irrelevant. */
function findSocialManagerApiId(manifest: AppManifest): string | undefined {
  return Object.values(manifest.infra.apis ?? {}).find(
    (api) =>
      api.origin === 'internal' &&
      Object.values(api.handlers ?? {}).some((handler) =>
        handler.capability.startsWith('projects.social.'),
      ),
  )?.id;
}
