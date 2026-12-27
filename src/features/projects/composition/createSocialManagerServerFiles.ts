import type { AppManifest } from '@ankhorage/contracts';

/*** Generate the thin local Social Manager entrypoint only from declared internal API capabilities. */
export function createSocialManagerServerFiles(
  manifest: AppManifest,
  environment: string | undefined,
): Readonly<{
  apiId: string | undefined;
  files: readonly Readonly<{ relativePath: string; source: string }>[];
  scaffoldOptions: Readonly<{
    environment?: string;
    operationInvalidationSubscription?: Readonly<{ apiId: string; operationId: string }>;
  }>;
}> {
  const apiId = findSocialManagerApiId(manifest);
  return {
    apiId,
    files:
      apiId === undefined
        ? []
        : [
            {
              relativePath: 'src/server/socialManager.ts',
              source: `import manifest from '../ankh.manifest';\nimport { createTrustedSocialManagerLocalServerAsync, findTrustedSocialManagerApiDefinition } from '@ankhorage/projects';\n\nconst definition = findTrustedSocialManagerApiDefinition(manifest);\nif (!definition) throw new Error('Social Manager API declaration is missing.');\nconst token = process.env.SOCIAL_MANAGER_DEVELOPMENT_TOKEN;\nif (!token) throw new Error('SOCIAL_MANAGER_DEVELOPMENT_TOKEN is required.');\nconst server = await createTrustedSocialManagerLocalServerAsync({\n  appId: manifest.metadata.slug,\n  dataDirectory: process.env.SOCIAL_MANAGER_DATA_DIRECTORY ?? '.social-manager-data',\n  definition,\n  development: { enabled: true, hostname: '127.0.0.1', token },\n  scope: { tenantId: 'local', projectId: manifest.metadata.slug, environmentId: 'local' },\n  caller: { tenantId: 'local', projectId: manifest.metadata.slug, environmentId: 'local', actorId: 'local-developer' },\n});\nawait server.listenAsync(Number(process.env.SOCIAL_MANAGER_PORT ?? '4310'));\nconst shutdownAsync = async () => { await server.closeAsync(); process.exitCode = 0; };\nprocess.once('SIGINT', shutdownAsync);\nprocess.once('SIGTERM', shutdownAsync);\n`,
            },
          ],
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
