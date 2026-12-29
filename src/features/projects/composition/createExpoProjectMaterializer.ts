import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import type { AppManifest } from '@ankhorage/contracts';
import type { NavigatorGenerationBindings } from '@ankhorage/contracts/navigator';
import {
  resolveExpoRuntimeGeneratedAppScaffold,
  resolveExpoRuntimeGeneratedAppSources,
} from '@ankhorage/expo-runtime/generated-app';
import { resolveExpoRuntimePlan } from '@ankhorage/expo-runtime/planning';
import { materializeTemplateRevision } from '@ankhorage/templates';

import type {
  Project,
  ProjectManifestRevision,
  ProjectTemplateSelection,
} from '../../../types/projects.js';
import { applyWorkerMaterialization } from '../../worker-materialization/composition/composeWorkerMaterialization.js';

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
import {
  createTrustedUwmHostServerFiles,
  type TrustedUwmHostServerMaterialization,
} from './createTrustedUwmHostServerFiles.js';
import { resolveBunLockfileAsync } from './resolveBunLockfileAsync.js';
import { resolvePackageSource } from './resolvePackageSource.js';

/*** Inputs fixed by the host before materializing one immutable Projects revision. */
export interface CreateExpoProjectMaterializerInput {
  readonly navigator: NavigatorMaterializationInput;
  readonly targetDirectory: string;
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

/*** Coordinate owner plans and Template output into one prevalidated caller-owned Expo target. */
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
    revision.manifest,
    project.id,
    input.navigator,
    input.targetEnvironment,
    input.trustedUwmHost,
    input.socialManagerProductionServer,
  );
  const projectTemplate = selectProjectTemplate(project, input.template);
  const stagingDirectory = await mkdtemp(`${dirname(targetDirectory)}/.ankhorage-projects-`);
  try {
    const template = await ownerApis.materializeTemplateRevision({
      cwd: stagingDirectory,
      projectSlug: revision.manifest.metadata.slug,
      template: projectTemplate,
      manifest: revision.manifest,
    });
    const templateFiles = await readTemplateFilesAsync(template.projectPath, template.createdFiles);
    assertNoPathCollisions(
      templateFiles.map(({ relativePath }) => relativePath),
      generatedFiles.map(({ relativePath }) => relativePath),
    );
    const applicationFiles = await appendLockfileAsync(generatedFiles, input.resolveLockfileAsync);
    await materializationFileSystem.writeFilesAsync(targetDirectory, [
      ...templateFiles,
      ...applicationFiles,
    ]);
    return createMaterializationResult(
      project,
      revision,
      targetDirectory,
      templateFiles,
      applicationFiles,
    );
  } finally {
    await rm(stagingDirectory, { recursive: true, force: true });
  }
}

/*** Complete the generated files with the lockfile of their final package manifest. */
async function appendLockfileAsync(
  files: readonly MaterializedFile[],
  resolveLockfileAsync = resolveBunLockfileAsync,
): Promise<readonly MaterializedFile[]> {
  const source = await resolveLockfileAsync(resolvePackageSource(files));
  return [...files, { relativePath: 'bun.lock', source }];
}

/*** Select persisted provenance when available, otherwise retain the verified legacy selector path. */
function selectProjectTemplate(
  project: Project,
  configuredTemplate: ProjectTemplateSelection | undefined,
): ProjectTemplateSelection {
  const { template } = project;
  if (template === undefined) {
    if (configuredTemplate === undefined) {
      throw new Error(`Project '${project.id}' has no verified template provenance.`);
    }
    return configuredTemplate;
  }
  if (
    configuredTemplate !== undefined &&
    (configuredTemplate.category !== template.category || configuredTemplate.slug !== template.slug)
  ) {
    throw new Error(`Project '${project.id}' template provenance conflicts with the materializer.`);
  }
  return { category: template.category, slug: template.slug };
}

/*** Produce every Runtime- and Navigator-owned file before Template or target filesystem writes. */
function createGeneratedFiles(
  manifest: AppManifest,
  projectId: string,
  navigatorInput: CreateExpoProjectMaterializerInput['navigator'],
  targetEnvironment: string | undefined,
  trustedUwmHost: CreateExpoProjectMaterializerInput['trustedUwmHost'],
  socialManagerProductionServer: CreateExpoProjectMaterializerInput['socialManagerProductionServer'],
): readonly MaterializedFile[] {
  const { runtimePlan, runtime } = createRuntimeSources(manifest);
  const socialManager = createSocialManagerServerFiles(
    manifest,
    targetEnvironment,
    socialManagerProductionServer,
  );
  const uwm = createTrustedUwmHostServerFiles(manifest, targetEnvironment, trustedUwmHost);
  const scaffold = ownerApis.resolveExpoRuntimeGeneratedAppScaffold(
    manifest,
    runtimePlan,
    socialManager.scaffoldOptions,
  );
  const { navigatorBindings, packageSource } = composeGeneratedRuntimeMaterialization({
    callerBindings: navigatorInput.bindings,
    packageSource: resolvePackageSource(scaffold.files),
    runtimeBindings: runtime.navigatorBindings,
    runtimeDependencies: runtime.dependencies,
    socialManager: socialManager.files.length > 0,
    socialManagerProduction: socialManager.files.length > 0 && targetEnvironment !== 'local',
    trustedUwmHost: uwm.length > 0,
  });
  const navigator = createNavigatorMaterializationFiles(
    manifest,
    navigatorInput,
    navigatorBindings,
  );
  const source = addNavigatorDependencies(packageSource, navigator.dependencies);
  const app = applyWorkerMaterialization(manifest, projectId, source, targetEnvironment);
  const files = [
    ...createScaffoldMaterializationFiles(scaffold.files, app.packageSource),
    ...runtime.files,
    {
      relativePath: 'src/ankh.manifest.ts',
      source: createManifestSource(manifest),
    },
    ...app.files,
    ...navigator.files,
    ...socialManager.files,
    ...uwm,
  ];
  return assertUniqueRelativePaths(files);
}

/*** Emit and validate the Runtime-owned source plan before it is composed with Navigator or Worker files. */
function createRuntimeSources(manifest: AppManifest): Readonly<{
  runtime: RuntimeGeneratedSources;
  runtimePlan: RuntimePlan;
}> {
  const runtimePlan = ownerApis.resolveExpoRuntimePlan(manifest);
  assertNoErrors(runtimePlan.diagnostics, 'Expo Runtime');
  const runtime = ownerApis.resolveExpoRuntimeGeneratedAppSources(manifest, runtimePlan, {
    manifestModuleSpecifier: '../ankh.manifest',
    screenModuleSpecifier: '@/generated/runtimeManifestScreens',
  });
  assertNoErrors(runtime.diagnostics, 'Expo Runtime');
  return { runtimePlan, runtime };
}

/*** Return the stable public materialization identity and complete sorted generated-file inventory. */
function createMaterializationResult(
  project: Project,
  revision: ProjectManifestRevision,
  targetDirectory: string,
  templateFiles: readonly MaterializedFile[],
  generatedFiles: readonly MaterializedFile[],
): ExpoProjectMaterializationResult {
  return {
    projectId: project.id,
    revisionId: revision.id,
    targetDirectory,
    files: [...templateFiles, ...generatedFiles]
      .map(({ relativePath }) => relativePath)
      .sort((left, right) => left.localeCompare(right)),
  };
}

/*** Narrow the released owner API boundary so optional peer implementations cannot leak into Projects. */
const ownerApis = {
  materializeTemplateRevision: materializeTemplateRevision,
  resolveExpoRuntimePlan: resolveExpoRuntimePlan as unknown as (
    manifest: Pick<AppManifest, 'screens'>,
  ) => RuntimePlan,
  resolveExpoRuntimeGeneratedAppSources: resolveExpoRuntimeGeneratedAppSources as unknown as (
    manifest: AppManifest,
    plan: RuntimePlan,
    options: Readonly<{ manifestModuleSpecifier: string; screenModuleSpecifier: string }>,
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
    typeof ownerApis.materializeTemplateRevision !== 'function' ||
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

/*** Read exactly the files reported by Templates while keeping every path inside its staging project. */
async function readTemplateFilesAsync(
  projectPath: string,
  files: readonly string[],
): Promise<readonly MaterializedFile[]> {
  return Promise.all(
    files.map(async (relativePath) => ({
      relativePath: materializationFileSystem.assertSafeRelativePath(projectPath, relativePath),
      source: await readFile(resolve(projectPath, relativePath)),
    })),
  );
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
  templatePaths: readonly string[],
  generatedPaths: readonly string[],
): void {
  const templatePathSet = new Set(templatePaths);
  const collision = generatedPaths.find((path) => templatePathSet.has(path));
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
