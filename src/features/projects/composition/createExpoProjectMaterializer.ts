import type { AppManifest } from '@ankhorage/contracts';
import type { NavigatorGenerationBindings } from '@ankhorage/contracts/navigator';
import {
  type ExpoRuntimeGeneratedAppComponentRegistryEntry,
  type ExpoRuntimeGeneratedAppHostExtensions,
  resolveExpoRuntimeGeneratedAppScaffold,
  resolveExpoRuntimeGeneratedAppSources,
} from '@ankhorage/expo-runtime/generated-app';
import { resolveExpoRuntimePlan } from '@ankhorage/expo-runtime/planning';

import type {
  Project,
  ProjectManifestRevision,
  ProjectTemplateSelection,
} from '../../../types/projects.js';
import { applyWorkerMaterialization } from '../../worker-materialization/composition/composeWorkerMaterialization.js';

import { addApplicationDependencies } from './addApplicationDependencies.js';
import {
  addNavigatorDependencies,
  composeGeneratedRuntimeMaterialization,
} from './composeGeneratedRuntimeMaterialization.js';
import { createManifestSource } from './createManifestSource.js';
import {
  createMaterializationFileSystem,
  type MaterializationFile,
} from './createMaterializationFileSystem.js';
import {
  createNavigatorMaterializationFiles,
  type NavigatorMaterializationInput,
} from './createNavigatorMaterializationFiles.js';
import { createScaffoldMaterializationFiles } from './createScaffoldMaterializationFiles.js';
import {
  createSocialManagerServerFiles,
  type SocialManagerProductionServerMaterialization,
} from './createSocialManagerServerFiles.js';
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
  assertReleasedOwnerApis();
  const targetDirectory = await materializationFileSystem.assertEmptyTargetDirectoryAsync(
    input.targetDirectory,
  );
  const generatedFiles = createGeneratedFiles(
    prepareUwmMaterialization(revision.manifest, input.targetEnvironment, input.trustedUwmHost),
    project.id,
    input.navigator,
    input.targetEnvironment,
    input.socialManagerProductionServer,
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

/*** Produce every Runtime- and Navigator-owned file before content or target filesystem writes. */
function createGeneratedFiles(
  preparedUwm: ReturnType<typeof prepareUwmMaterialization>,
  projectId: string,
  navigatorInput: CreateExpoProjectMaterializerInput['navigator'],
  targetEnvironment: string | undefined,
  socialManagerProductionServer: CreateExpoProjectMaterializerInput['socialManagerProductionServer'],
  hostExtensions: ExpoRuntimeGeneratedAppHostExtensions,
  componentRegistryEntries: CreateExpoProjectMaterializerInput['componentRegistryEntries'],
): readonly MaterializedFile[] {
  const { generatedManifest, uwm } = preparedUwm;
  const socialManager = createSocialManagerServerFiles(
    generatedManifest,
    targetEnvironment,
    socialManagerProductionServer,
  );
  const { runtime, scaffold } = createRuntimeSources(
    generatedManifest,
    { ...socialManager.scaffoldOptions, ...hostExtensions },
    componentRegistryEntries,
  );
  const { navigatorBindings, packageSource } = composeGeneratedRuntimeMaterialization({
    callerBindings: navigatorInput.bindings,
    packageSource: resolvePackageSource(scaffold.files),
    runtimeBindings: runtime.navigatorBindings,
    runtimeDependencies: runtime.dependencies,
    socialManager: socialManager.files.length > 0,
    socialManagerProduction: socialManager.production,
    trustedUwmHost: uwm.length > 0,
  });
  const navigator = createNavigatorMaterializationFiles(
    generatedManifest,
    navigatorInput,
    navigatorBindings,
  );
  const source = addNavigatorDependencies(packageSource, navigator.dependencies);
  const app = applyWorkerMaterialization(generatedManifest, projectId, source, targetEnvironment);
  const files = [
    ...createScaffoldMaterializationFiles(scaffold.files, app.packageSource),
    ...runtime.files,
    {
      relativePath: 'src/ankh.manifest.ts',
      source: createManifestSource(generatedManifest),
    },
    ...app.files,
    ...navigator.files,
    ...socialManager.files,
    ...uwm,
  ];
  return assertUniqueRelativePaths(files);
}

/*** Emit and validate the Runtime-owned source plan before it is composed with Navigator or Worker files. */
function createRuntimeSources(
  manifest: AppManifest,
  scaffoldOptions: Parameters<typeof ownerApis.resolveExpoRuntimeGeneratedAppScaffold>[2],
  componentRegistryEntries: CreateExpoProjectMaterializerInput['componentRegistryEntries'],
) {
  const runtimePlan = ownerApis.resolveExpoRuntimePlan(manifest);
  assertNoErrors(runtimePlan.diagnostics, 'Expo Runtime');
  const runtime = ownerApis.resolveExpoRuntimeGeneratedAppSources(manifest, runtimePlan, {
    manifestModuleSpecifier: '../ankh.manifest',
    screenModuleSpecifier: '@/generated/runtimeManifestScreens',
    ...(componentRegistryEntries === undefined ? {} : { componentRegistryEntries }),
  });
  assertNoErrors(runtime.diagnostics, 'Expo Runtime');
  const scaffold = ownerApis.resolveExpoRuntimeGeneratedAppScaffold(
    manifest,
    runtimePlan,
    scaffoldOptions,
  );
  return { runtime, scaffold };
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

/*** Narrow the released owner API boundary so optional peer implementations cannot leak into Projects. */
const ownerApis = {
  resolveExpoRuntimePlan: resolveExpoRuntimePlan as unknown as (
    manifest: Pick<AppManifest, 'screens'>,
  ) => RuntimePlan,
  resolveExpoRuntimeGeneratedAppSources: resolveExpoRuntimeGeneratedAppSources as unknown as (
    manifest: AppManifest,
    plan: RuntimePlan,
    options: Readonly<{
      manifestModuleSpecifier: string;
      screenModuleSpecifier: string;
      componentRegistryEntries?: CreateExpoProjectMaterializerInput['componentRegistryEntries'];
    }>,
  ) => RuntimeGeneratedSources,
  resolveExpoRuntimeGeneratedAppScaffold: resolveExpoRuntimeGeneratedAppScaffold as unknown as (
    manifest: Pick<AppManifest, 'metadata'>,
    plan: RuntimePlan,
    options: NonNullable<Parameters<typeof resolveExpoRuntimeGeneratedAppScaffold>[2]>,
  ) => Readonly<{ files: readonly Readonly<{ relativePath: string; source: string }>[] }>,
};

const materializationFileSystem = createMaterializationFileSystem();

type RuntimePlan = Readonly<{
  diagnostics: readonly Readonly<{ message: string; severity: 'error' | 'warning' }>[];
}>;

/*** Reject unavailable owner emitters rather than reproducing their source in Projects. */
function assertReleasedOwnerApis(): void {
  if (
    typeof ownerApis.resolveExpoRuntimePlan !== 'function' ||
    typeof ownerApis.resolveExpoRuntimeGeneratedAppSources !== 'function' ||
    typeof ownerApis.resolveExpoRuntimeGeneratedAppScaffold !== 'function'
  ) {
    throw new Error('Required released owner materialization API is unavailable.');
  }
}

/*** Reject owner diagnostics that make a generated application invalid before filesystem side effects. */
function assertNoErrors(
  diagnostics: readonly Readonly<{ message: string; severity: 'error' | 'warning' }>[],
  owner: string,
): void {
  const errors = diagnostics.filter(({ severity }) => severity === 'error');
  if (errors.length > 0) {
    throw new Error(
      `${owner} cannot materialize this revision: ${errors.map(({ message }) => message).join(' ')}`,
    );
  }
}

/*** Reject duplicate paths emitted by one owner before any write can begin. */
function assertUniqueRelativePaths(
  files: readonly MaterializedFile[],
): readonly MaterializedFile[] {
  if (new Set(files.map(({ relativePath }) => relativePath)).size !== files.length) {
    throw new Error('An owner emitted duplicate generated file paths.');
  }
  return files;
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

type RuntimeGeneratedSources = Readonly<{
  dependencies: Readonly<Record<string, string>>;
  diagnostics: readonly Readonly<{ message: string; severity: 'error' | 'warning' }>[];
  files: readonly Readonly<{ relativePath: string; source: string }>[];
  navigatorBindings: NavigatorGenerationBindings;
}>;
