import { join } from 'node:path';

import { createSupabaseServerCallerAuthenticationPort } from '@ankhorage/auth-supabase';
import { FileFlowPersistenceAdapter, FileFlowRuntimeStore } from '@ankhorage/flow';
import { createEnvironmentInfraSecretPort } from '@ankhorage/infra';
import {
  createBunSupabaseVaultSqlClient,
  createSupabaseVaultAdapter,
} from '@ankhorage/secrets-supabase-vault';

import type { SocialManagerDeclarativeHostPolicy } from '../../../types/socialManagerDeclarativeHost.js';
import { createSocialManagerFlowSecurityAsync } from '../adapters/createSocialManagerFlowSecurityAsync.js';
import { createSocialManagerSecurityEdgesAsync } from '../adapters/createSocialManagerSecurityEdgesAsync.js';
import { validateSocialManagerDeclarativeHostPolicy } from '../domain/validateSocialManagerDeclarativeHostPolicy.js';

import type { CreateTrustedSocialManagerDeclarativeServerInput } from './createTrustedSocialManagerDeclarativeServerAsync.js';
import { createTrustedSocialManagerFileSystemPersistenceAsync } from './createTrustedSocialManagerFileSystemPersistenceAsync.js';
import type { TrustedSocialManagerHost } from './createTrustedSocialManagerHost.js';
import { findTrustedSocialManagerApiDefinition } from './createTrustedSocialManagerLocalServerAsync.js';
import { createTrustedSocialManagerProductionHost } from './createTrustedSocialManagerProductionHost.js';

/*** Compose the published production Trusted Host from scoped released owner adapters. */
export async function createTrustedSocialManagerDeclarativeHostAsync(
  input: CreateTrustedSocialManagerDeclarativeServerInput,
): Promise<TrustedSocialManagerHost> {
  const { manifest, policy, supabase } = input;
  validateSocialManagerDeclarativeHostPolicy(
    manifest,
    policy,
    input.projectId,
    input.targetEnvironment,
  );
  if (!supabase.url.trim() || !supabase.anonKey.trim())
    throw new Error('Social Manager Supabase public outputs are missing.');
  const definition = findTrustedSocialManagerApiDefinition(manifest);
  if (!definition) throw new Error('Social Manager API declaration is missing.');
  const sql = await createEnvironmentInfraSecretPort(process.env).resolveAsync(
    policy.sqlConnectionReference,
  );
  if (!sql.ok)
    throw new Error('Social Manager privileged SQL connection reference is unavailable.');
  const secretStore = createSupabaseVaultAdapter({
    client: createBunSupabaseVaultSqlClient(sql.value),
  });
  const persistence = await createTrustedSocialManagerFileSystemPersistenceAsync(
    policy.dataDirectory,
  );
  const flow = await createPublicationFlowAsync(policy, secretStore);
  return createProductionHost(input, definition, persistence, flow);
}

/*** Bind verified Supabase subjects and exact operation grants to the production host. */
function createProductionHost(
  input: CreateTrustedSocialManagerDeclarativeServerInput,
  definition: NonNullable<ReturnType<typeof findTrustedSocialManagerApiDefinition>>,
  persistence: Awaited<ReturnType<typeof createTrustedSocialManagerFileSystemPersistenceAsync>>,
  flow: Awaited<ReturnType<typeof createPublicationFlowAsync>>,
): TrustedSocialManagerHost {
  const { manifest, policy, supabase } = input;
  const authentication = createSupabaseServerCallerAuthenticationPort(supabase);
  const scope = {
    tenantId: policy.tenantId,
    projectId: policy.projectId,
    environmentId: policy.environment,
  };
  const unavailableAsync = (): Promise<never> =>
    Promise.reject(new Error('Social provider authorization is unavailable.'));
  return createTrustedSocialManagerProductionHost({
    appId: manifest.metadata.slug,
    definition,
    scope,
    persistence,
    publication: { flow },
    authenticateCallerAsync: async (request) => {
      const bearer = request.headers.authorization?.match(/^Bearer (\S+)$/iu)?.[1];
      const result = await authentication.authenticateCaller(
        bearer === undefined ? {} : { credential: bearer },
      );
      return result.status === 'authenticated' &&
        policy.grants.some((grant) => grant.subject === result.caller.id)
        ? { ...scope, actorId: result.caller.id }
        : undefined;
    },
    authorizeCallerAsync: ({ caller, operationId }) =>
      Promise.resolve(
        policy.grants.some(
          (grant) => grant.subject === caller.actorId && grant.operations.includes(operationId),
        ),
      ),
    targetDiscovery: {
      discoverAuthorizedTargetsAsync: unavailableAsync,
      resolveAuthorizedTargetAsync: unavailableAsync,
    },
    resolveProviderAsync: unavailableAsync,
  });
}

/*** Bind durable Flow security, audit, rate limits, and worker storage to the same directory. */
async function createPublicationFlowAsync(
  policy: SocialManagerDeclarativeHostPolicy,
  secretStore: ReturnType<typeof createSupabaseVaultAdapter>,
) {
  const store = FileFlowRuntimeStore(join(policy.dataDirectory, 'social-flow-runtime.json'));
  const edges = await createSocialManagerSecurityEdgesAsync(policy.dataDirectory, policy.rateLimit);
  const security = await createSocialManagerFlowSecurityAsync(policy.dataDirectory, {
    ...edges,
    grants: policy.grants
      .filter((grant) =>
        grant.operations.some((operation) => operation.startsWith('projects.social.publications.')),
      )
      .map((grant) => ({
        actorId: grant.subject,
        capability: 'projects.social.publication.execute',
        tenantId: policy.tenantId,
        projectId: policy.projectId,
        environment: policy.environment,
      })),
    scope: {
      tenantId: policy.tenantId,
      projectId: policy.projectId,
      environmentId: policy.environment,
    },
    secretStore,
    store,
  });
  return {
    store,
    security,
    persistence: FileFlowPersistenceAdapter(join(policy.dataDirectory, 'social-flow-worker.json')),
  };
}
