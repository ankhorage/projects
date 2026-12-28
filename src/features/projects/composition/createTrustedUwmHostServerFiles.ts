import type { AppManifest } from '@ankhorage/contracts';
import { quoteJavaScriptString } from '@ankhorage/utility/string';

import { UWM_CAPABILITIES } from '../../../capabilities/uwm.js';
import { UWM_SCIENCE_OPERATION_CAPABILITIES } from '../../../capabilities/uwmScienceOperations.js';

const UWM_BASELINE_CAPABILITY_IDS: ReadonlySet<string> = new Set([
  'projects.uwm.files.upload',
  'projects.uwm.files.download',
  'projects.uwm.lab.import',
  'projects.uwm.science.export',
  'projects.uwm.events.candidates',
  'projects.uwm.events.evidence',
  'projects.uwm.measurements.compare',
]);
const UWM_CAPABILITY_IDS: ReadonlySet<string> = new Set(
  [...UWM_CAPABILITIES, ...UWM_SCIENCE_OPERATION_CAPABILITIES].map(({ id }) => id),
);
const PROJECTS_PACKAGE_NAME = '@ankhorage/projects';

/*** The server-only source module that supplies one environment's trusted UWM host inputs. */
export interface TrustedUwmHostServerMaterialization {
  /** The materialization target the supplied trusted inputs serve. */
  readonly environment: string;
  /** The deployment owner's server-only input factory source. */
  readonly inputModuleSource: Readonly<{ relativePath: string; source: string }>;
  /** A generated-app module that creates real server-only host inputs; no values are embedded. */
  readonly inputModuleSpecifier: string;
}

/*** Emit the canonical trusted UWM server entry only for the complete declared Projects capability set. */
export function createTrustedUwmHostServerFiles(
  manifest: AppManifest,
  targetEnvironment: string | undefined,
  configured: TrustedUwmHostServerMaterialization | undefined,
): readonly Readonly<{ relativePath: string; source: string }>[] {
  const declared = readDeclaredUwmCapabilities(manifest);
  if (declared.length === 0) {
    if (configured !== undefined) {
      throw new Error('Trusted UWM host inputs require declared Projects UWM capabilities.');
    }
    return [];
  }
  assertCompleteUwmRequirements(declared);
  if (targetEnvironment === undefined) {
    throw new Error('Trusted UWM host materialization requires a target environment.');
  }
  if (configured === undefined) {
    throw new Error(
      `Trusted UWM host inputs are required for target environment '${targetEnvironment}'.`,
    );
  }
  if (configured.environment !== targetEnvironment) {
    throw new Error(
      `Trusted UWM host inputs target '${configured.environment}', not '${targetEnvironment}'.`,
    );
  }
  if (!configured.inputModuleSpecifier.trim()) {
    throw new Error('Trusted UWM host input module specifier is required.');
  }
  if (
    !configured.inputModuleSource.relativePath.trim() ||
    !configured.inputModuleSource.source.trim()
  ) {
    throw new Error('Trusted UWM host input module source is required.');
  }
  return [
    configured.inputModuleSource,
    {
      relativePath: 'src/server/uwm.ts',
      source: createTrustedUwmHostServerSource(configured.inputModuleSpecifier, targetEnvironment),
    },
  ];
}

/*** Collect only the UWM requirements whose capability ids are owned by the canonical host. */
function readDeclaredUwmCapabilities(manifest: AppManifest) {
  return (manifest.requires?.capabilities ?? []).filter(({ capability }) =>
    UWM_CAPABILITY_IDS.has(capability),
  );
}

/*** Require the published baseline while allowing declared feature additions to remain optional. */
function assertCompleteUwmRequirements(
  requirements: readonly Readonly<{
    capability: string;
    provider?: Readonly<{ packageName: string }>;
  }>[],
): void {
  const declared = new Set(requirements.map(({ capability }) => capability));
  if (![...UWM_BASELINE_CAPABILITY_IDS].every((capability) => declared.has(capability))) {
    throw new Error('Trusted UWM host requires all published Projects UWM capabilities.');
  }
  if (requirements.some(({ provider }) => provider?.packageName !== PROJECTS_PACKAGE_NAME)) {
    throw new Error('Trusted UWM host capabilities must be provided by @ankhorage/projects.');
  }
}

/*** Render the server-only entry that obtains concrete trusted inputs from the deployment owner. */
function createTrustedUwmHostServerSource(
  inputModuleSpecifier: string,
  environment: string,
): string {
  const moduleSpecifier = quoteJavaScriptString(inputModuleSpecifier);
  const targetEnvironment = quoteJavaScriptString(environment);
  return `import manifest from '../ankh.manifest';
import { createTrustedUwmHost, type CreateTrustedUwmHostInput } from '@ankhorage/projects';
import { createTrustedUwmHostInput } from ${moduleSpecifier};

const input: CreateTrustedUwmHostInput = createTrustedUwmHostInput({ manifest, targetEnvironment: ${targetEnvironment} });
if (input.appId !== manifest.metadata.slug || input.scope.environmentId !== ${targetEnvironment}) {
  throw new Error('Trusted UWM host inputs are absent or incompatible with this generated deployment.');
}

export default createTrustedUwmHost(input);
`;
}
