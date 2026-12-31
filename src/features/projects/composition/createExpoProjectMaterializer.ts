import type {
  ExpoRuntimeGeneratedAppComponentRegistryEntry,
  ExpoRuntimeGeneratedAppHostExtensions,
} from '@ankhorage/expo-runtime/generated-app';

import type {
  Project,
  ProjectManifestRevision,
  ProjectTemplateSelection,
} from '../../../types/projects.js';
import type { SocialManagerDeclarativeHostMaterialization } from '../../../types/socialManagerDeclarativeHost.js';

import { addApplicationDependencies } from './addApplicationDependencies.js';
import { createGeneratedExpoProjectFiles } from './createGeneratedExpoProjectFiles.js';
import {
  createMaterializationFileSystem,
  type MaterializationFile,
} from './createMaterializationFileSystem.js';
import type { NavigatorMaterializationInput } from './createNavigatorMaterializationFiles.js';
import type { SocialManagerProductionServerMaterialization } from './createSocialManagerServerFiles.js';
import type { TrustedUwmHostServerMaterialization } from './createTrustedUwmHostServerFiles.js';
import { prepareUwmMaterialization } from './prepareUwmMaterialization.js';
import { readProjectContentFilesAsync } from './readProjectContentFilesAsync.js';
import { resolveBunLockfileAsync } from './resolveBunLockfileAsync.js';
import { resolvePackageSource } from './resolvePackageSource.js';

/*** Inputs fixed by the host before materializing one immutable Projects revision. */
export interface CreateExpoProjectMaterializerInput {
  readonly navigator: NavigatorMaterializationInput;
  readonly targetDirectory: string;
  /** Expo Runtime host extension: static import and state paths of the application binding context. */
  readonly applicationBindingContext?: ExpoRuntimeGeneratedAppHostExtensions['applicationBindingContext'];
  /** Expo Runtime host extension: static import of the application-owned capability executor. */
  readonly applicationCapabilityExecutor?: ExpoRuntimeGeneratedAppHostExtensions['applicationCapabilityExecutor'];
  /**
   * Packages that application-owned modules import, as package name to version range. Declared in the
   * generated package and its lockfile; a range that differs from a generated one is rejected.
   */
  readonly applicationDependencies?: Readonly<Record<string, string>>;
  /**
   * Root of the application that owns the revision's manifest and its bundled assets. Selects
   * materialization without a catalog Template, so it cannot be combined with template provenance.
   */
  readonly applicationDirectory?: string;
  /** Expo Runtime registry: static imports of the application-owned components its screens render. */
  readonly componentRegistryEntries?: readonly ExpoRuntimeGeneratedAppComponentRegistryEntry[];
  /** Expo Runtime host extension: declared internal APIs that the page's own origin serves. */
  readonly sameOriginInternalApiIds?: ExpoRuntimeGeneratedAppHostExtensions['sameOriginInternalApiIds'];
  /** Environment-bound policy and canonical Infra ledger for the package-owned authenticated host. */
  readonly socialManagerDeclarativeHost?: SocialManagerDeclarativeHostMaterialization;
  /** Explicit server-only Social Manager production inputs for the selected environment. */
  readonly socialManagerProductionServer?: SocialManagerProductionServerMaterialization;
  /** Manifest environment this build targets; Worker hosting is generated only when it runs on Workers. */
  readonly targetEnvironment?: string;
  /** Retained only to validate legacy callers against the Project-owned selector. */
  readonly template?: ProjectTemplateSelection;
  /** Explicit server-only UWM inputs for one target environment; never written into the manifest. */
  readonly trustedUwmHost?: TrustedUwmHostServerMaterialization;
  /**
   * Resolve the `bun.lock` for the generated package manifest. Defaults to the host's Bun with
   * lifecycle scripts disabled and without installing packages.
   */
  readonly resolveLockfileAsync?: (packageSource: string) => Promise<string>;
}

export interface ExpoProjectMaterializationResult {
  readonly files: readonly string[];
  readonly projectId: string;
  readonly revisionId: string;
  readonly targetDirectory: string;
}

export interface ExpoProjectMaterializer {
  materializeAsync(
    input: Readonly<{
      project: Project;
      revision: ProjectManifestRevision;
    }>,
  ): Promise<ExpoProjectMaterializationResult>;
}

/*** Create the public, caller-targeted Expo materializer for stored immutable project revisions. */
export function createExpoProjectMaterializer(
  input: CreateExpoProjectMaterializerInput,
): ExpoProjectMaterializer {
  return {
    materializeAsync: async ({ project, revision }) =>
      materializeExpoProjectAsync(input, project, revision),
  };
}

/*** Coordinate owner plans and application or Template content into one prevalidated caller-owned Expo target. */
async function materializeExpoProjectAsync(
  input: CreateExpoProjectMaterializerInput,
  project: Project,
  revision: ProjectManifestRevision,
): Promise<ExpoProjectMaterializationResult> {
  const targetDirectory = await materializationFileSystem.assertEmptyTargetDirectoryAsync(
    input.targetDirectory,
  );
  const generatedFiles = createGeneratedExpoProjectFiles(
    prepareUwmMaterialization(revision.manifest, input.targetEnvironment, input.trustedUwmHost),
    project.id,
    input.navigator,
    input.targetEnvironment,
    input.socialManagerProductionServer,
    input.socialManagerDeclarativeHost,
    selectHostExtensions(input),
    input.componentRegistryEntries,
  );
  const contentFiles = await readProjectContentFilesAsync({
    applicationDirectory: input.applicationDirectory,
    configuredTemplate: input.template,
    project,
    revision,
    targetDirectory,
  });
  assertNoPathCollisions(
    contentFiles.map(({ relativePath }) => relativePath),
    generatedFiles.map(({ relativePath }) => relativePath),
  );
  const applicationFiles = await appendLockfileAsync(
    addApplicationDependencies(generatedFiles, input.applicationDependencies),
    input.resolveLockfileAsync,
  );
  await materializationFileSystem.writeFilesAsync(targetDirectory, [
    ...contentFiles,
    ...applicationFiles,
  ]);
  return createMaterializationResult(
    project,
    revision,
    targetDirectory,
    contentFiles,
    applicationFiles,
  );
}

/*** Select the Runtime host extensions that the host configured, leaving absent ones unset. */
function selectHostExtensions(
  input: CreateExpoProjectMaterializerInput,
): ExpoRuntimeGeneratedAppHostExtensions {
  return {
    ...(input.applicationBindingContext === undefined
      ? {}
      : { applicationBindingContext: input.applicationBindingContext }),
    ...(input.applicationCapabilityExecutor === undefined
      ? {}
      : { applicationCapabilityExecutor: input.applicationCapabilityExecutor }),
    ...(input.sameOriginInternalApiIds === undefined
      ? {}
      : { sameOriginInternalApiIds: input.sameOriginInternalApiIds }),
  };
}

/*** Complete the generated files with the lockfile of their final package manifest. */
async function appendLockfileAsync(
  files: readonly MaterializedFile[],
  resolveLockfileAsync = resolveBunLockfileAsync,
): Promise<readonly MaterializedFile[]> {
  const source = await resolveLockfileAsync(resolvePackageSource(files));
  return [...files, { relativePath: 'bun.lock', source }];
}

/*** Return the stable public materialization identity and complete sorted generated-file inventory. */
function createMaterializationResult(
  project: Project,
  revision: ProjectManifestRevision,
  targetDirectory: string,
  contentFiles: readonly MaterializedFile[],
  generatedFiles: readonly MaterializedFile[],
): ExpoProjectMaterializationResult {
  return {
    projectId: project.id,
    revisionId: revision.id,
    targetDirectory,
    files: [...contentFiles, ...generatedFiles]
      .map(({ relativePath }) => relativePath)
      .sort((left, right) => left.localeCompare(right)),
  };
}

/*** Reject a collision across owner outputs instead of silently selecting one producer. */
function assertNoPathCollisions(
  contentPaths: readonly string[],
  generatedPaths: readonly string[],
): void {
  const contentPathSet = new Set(contentPaths);
  const collision = generatedPaths.find((path) => contentPathSet.has(path));
  if (collision !== undefined) {
    throw new Error(`Owner outputs collide at generated file path: ${collision}`);
  }
}
type MaterializedFile = MaterializationFile;
const materializationFileSystem = createMaterializationFileSystem();
