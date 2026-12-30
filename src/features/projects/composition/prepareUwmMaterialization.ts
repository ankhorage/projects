import type { AppManifest } from '@ankhorage/contracts';

import { composeUwmHostApiDefinition } from '../../trusted-uwm-host/domain/composeUwmHostApiDefinition.js';

import {
  createTrustedUwmHostServerFiles,
  type TrustedUwmHostServerMaterialization,
} from './createTrustedUwmHostServerFiles.js';

/*** Prepare the trusted host files and their matching client-visible declarations. */
export function prepareUwmMaterialization(
  manifest: AppManifest,
  targetEnvironment: string | undefined,
  trustedUwmHost: TrustedUwmHostServerMaterialization | undefined,
) {
  const uwm = createTrustedUwmHostServerFiles(manifest, targetEnvironment, trustedUwmHost);
  const generatedManifest = uwm.length > 0 ? composeUwmMaterializationManifest(manifest) : manifest;
  return { generatedManifest, uwm };
}

/*** Compose the trusted UWM declarations into the generated manifest without changing its revision. */
function composeUwmMaterializationManifest(manifest: AppManifest): AppManifest {
  const api = manifest.infra.apis?.['urban-water-monitor'];
  if (api?.origin !== 'internal') {
    throw new Error('Trusted UWM host requires the internal urban-water-monitor API.');
  }
  const definition = composeUwmHostApiDefinition(api);
  return {
    ...manifest,
    infra: {
      ...manifest.infra,
      apis: { ...manifest.infra.apis, [definition.id]: definition },
    },
  };
}
