import { createFastifyApiServer, registerFastifyCorsAsync } from '@ankhorage/api-fastify';
import type { AppManifest } from '@ankhorage/contracts';
import type { InternalRestApiDefinition } from '@ankhorage/contracts/data';

import type { SocialManagerCaller, SocialManagerScope } from '../../../types/socialManager.js';
import { SOCIAL_MANAGER_MEDIA_UPLOAD_POLICY } from '../constants/mediaUpload.js';

import { createSocialManagerLocalProviderFixtures } from './createSocialManagerLocalProviderFixtures.js';
import { createTrustedSocialManagerFileSystemPersistenceAsync } from './createTrustedSocialManagerFileSystemPersistenceAsync.js';
import { createTrustedSocialManagerLocalHostAsync } from './createTrustedSocialManagerLocalHostAsync.js';

export type CreateTrustedSocialManagerLocalServerAsyncInput = Readonly<{
  readonly appId: string;
  readonly caller: SocialManagerCaller;
  readonly dataDirectory: string;
  readonly definition: InternalRestApiDefinition;
  readonly development: Readonly<{
    readonly enabled: true;
    readonly hostname: '127.0.0.1' | '::1';
    readonly token: string;
  }>;
  readonly scope: SocialManagerScope;
}>;

export type TrustedSocialManagerLocalServer = Readonly<{
  readonly closeAsync: () => Promise<void>;
  readonly listenAsync: (port: number) => Promise<void>;
}>;

const EXPO_WEB_DEVELOPMENT_ORIGIN = 'http://localhost:8081';
// Canonical media identifiers are `media-<64 hex>-<64 hex>` (135 characters), above Fastify's default of 100.
export const MAX_ROUTE_PARAMETER_LENGTH = 135;

/*** Find the manifest-declared internal API that binds one or more Social Manager capabilities. */
export function findTrustedSocialManagerApiDefinition(
  manifest: AppManifest,
): InternalRestApiDefinition | undefined {
  return Object.values(manifest.infra.apis ?? {}).find(
    (api): api is InternalRestApiDefinition =>
      api.origin === 'internal' &&
      Object.values(api.handlers ?? {}).some((handler) =>
        handler.capability.startsWith('projects.social.'),
      ),
  );
}

/***
 * Compose the explicitly enabled loopback-only Social Manager development server.
 * It shares one durable Flow runtime between authenticated HTTP operations and the worker.
 */
export async function createTrustedSocialManagerLocalServerAsync(
  input: CreateTrustedSocialManagerLocalServerAsyncInput,
): Promise<TrustedSocialManagerLocalServer> {
  assertDevelopmentConfiguration(input);
  const persistence = await createTrustedSocialManagerFileSystemPersistenceAsync(
    input.dataDirectory,
  );
  const now = () => new Date().toISOString();
  const fixtures = createSocialManagerLocalProviderFixtures({
    operations: persistence.operations,
    now,
  });
  const host = await createTrustedSocialManagerLocalHostAsync({
    input,
    persistence,
    fixtures,
    now,
  });
  const worker = host.startWorkerAsync?.();
  if (!worker) throw new Error('Social Manager host did not expose its Flow worker lifecycle.');
  const server = createFastifyApiServer({
    bodyLimit: SOCIAL_MANAGER_MEDIA_UPLOAD_POLICY.maximumRequestBodyByteLength,
    routerOptions: { maxParamLength: MAX_ROUTE_PARAMETER_LENGTH },
    // An open invalidation stream never goes idle and would otherwise keep shutdown waiting.
    forceCloseConnections: true,
  });
  try {
    await registerFastifyCorsAsync(server, {
      origin: EXPO_WEB_DEVELOPMENT_ORIGIN,
      methods: ['DELETE', 'GET', 'HEAD', 'OPTIONS', 'PATCH', 'POST', 'PUT'],
      allowedHeaders: ['authorization', 'content-type'],
    });
    await host.registerFastifyAsync(server);
  } catch (error) {
    await worker.stop();
    await server.close();
    throw error;
  }
  return {
    listenAsync: async (port) => {
      if (!Number.isSafeInteger(port) || port < 1 || port > 65_535)
        throw new Error('Social Manager server port is invalid.');
      await server.listen({ host: input.development.hostname, port });
    },
    closeAsync: async () => {
      await worker.stop();
      await server.close();
    },
  };
}

/*** Reject production-shaped, non-loopback, or incomplete development configuration before storage is opened. */
function assertDevelopmentConfiguration(
  input: CreateTrustedSocialManagerLocalServerAsyncInput,
): void {
  if (
    !isLoopbackHost(input.development.hostname) ||
    !input.development.token.trim() ||
    input.caller.tenantId !== input.scope.tenantId ||
    input.caller.projectId !== input.scope.projectId ||
    input.caller.environmentId !== input.scope.environmentId ||
    !input.caller.actorId.trim()
  ) {
    throw new Error(
      'Social Manager development fixtures require an explicit loopback configuration.',
    );
  }
}

/*** Accept only literal loopback listeners so development fixtures cannot become remotely reachable. */
function isLoopbackHost(hostname: string): boolean {
  return hostname === '127.0.0.1' || hostname === '::1';
}
