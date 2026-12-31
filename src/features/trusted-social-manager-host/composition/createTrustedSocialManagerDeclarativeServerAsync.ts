import { createFastifyApiServer } from '@ankhorage/api-fastify';
import type { AppManifest } from '@ankhorage/contracts';

import type { SocialManagerDeclarativeHostPolicy } from '../../../types/socialManagerDeclarativeHost.js';
import { SOCIAL_MANAGER_MEDIA_UPLOAD_POLICY } from '../constants/mediaUpload.js';

import { createTrustedSocialManagerDeclarativeHostAsync } from './createTrustedSocialManagerDeclarativeHostAsync.js';
import { MAX_ROUTE_PARAMETER_LENGTH } from './createTrustedSocialManagerLocalServerAsync.js';

export type CreateTrustedSocialManagerDeclarativeServerInput = Readonly<{
  manifest: AppManifest;
  policy: SocialManagerDeclarativeHostPolicy;
  projectId: string;
  supabase: Readonly<{ anonKey: string; url: string }>;
  targetEnvironment: string;
}>;

/*** Run one authenticated HTTP and worker lifecycle from the package-owned composition. */
export async function createTrustedSocialManagerDeclarativeServerAsync(
  input: CreateTrustedSocialManagerDeclarativeServerInput,
): Promise<Readonly<{ closeAsync: () => Promise<void>; listenAsync: () => Promise<void> }>> {
  const host = await createTrustedSocialManagerDeclarativeHostAsync(input);
  const worker = host.startWorkerAsync?.();
  if (!worker) throw new Error('Social Manager production host has no Flow worker.');
  const server = createFastifyApiServer({
    bodyLimit: SOCIAL_MANAGER_MEDIA_UPLOAD_POLICY.maximumRequestBodyByteLength,
    routerOptions: { maxParamLength: MAX_ROUTE_PARAMETER_LENGTH },
    forceCloseConnections: true,
  });
  try {
    await host.registerFastifyAsync(server);
  } catch (error) {
    await worker.stop();
    await server.close();
    throw error;
  }
  return {
    closeAsync: async () => {
      await worker.stop();
      await server.close();
    },
    listenAsync: async () => {
      await server.listen({ host: input.policy.hostname, port: input.policy.port });
    },
  };
}
