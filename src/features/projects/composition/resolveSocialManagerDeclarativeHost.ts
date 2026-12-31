import type { AppManifest } from '@ankhorage/contracts';
import type { InfraOutput } from '@ankhorage/contracts/infra';
import { getInfraEnvironmentOutputs } from '@ankhorage/infra';

import type { SocialManagerDeclarativeHostMaterialization } from '../../../types/socialManagerDeclarativeHost.js';
import { validateSocialManagerDeclarativeHostPolicy } from '../../trusted-social-manager-host/domain/validateSocialManagerDeclarativeHostPolicy.js';

/*** Select only canonical Supabase public outputs for an exact project and environment. */
export function resolveSocialManagerDeclarativeHost(
  manifest: AppManifest,
  projectId: string,
  environment: string,
  input: SocialManagerDeclarativeHostMaterialization,
): Readonly<{ anonKey: string; url: string }> {
  validateSocialManagerDeclarativeHostPolicy(manifest, input.policy, projectId, environment);
  const result = getInfraEnvironmentOutputs({
    manifest: manifest.infra,
    projectId,
    environment,
    previous: input.infraLedger,
  });
  if (!result.ok)
    throw new Error('Social Manager Infra outputs are unavailable for the selected scope.');
  return {
    url: requireOutput(result.value.outputs, projectId, environment, 'url'),
    anonKey: requireOutput(result.value.outputs, projectId, environment, 'anonKey'),
  };
}

/*** Require one exact public Supabase output owned by this project and environment. */
function requireOutput(
  outputs: readonly InfraOutput[],
  projectId: string,
  environment: string,
  name: string,
): string {
  const matches = outputs.filter(
    (output) =>
      output.owner.adapter === 'supabase' &&
      output.owner.projectId === projectId &&
      output.owner.environment === environment &&
      output.name === name &&
      output.visibility === 'public' &&
      typeof output.value === 'string' &&
      output.value.trim() !== '',
  );
  if (matches.length !== 1)
    throw new Error(`Social Manager requires one canonical Supabase ${name} output.`);
  return String(matches[0]?.visibility === 'public' ? matches[0].value : '');
}
