import type { AppManifest } from '@ankhorage/contracts';
import type { NavigatorGenerationBindings } from '@ankhorage/contracts/navigator';
import {
  type ExpoRuntimeGeneratedAppHostExtensions,
  resolveExpoRuntimeGeneratedAppScaffold,
  resolveExpoRuntimeGeneratedAppSources,
} from '@ankhorage/expo-runtime/generated-app';
import { resolveExpoRuntimePlan } from '@ankhorage/expo-runtime/planning';

import { applyWorkerMaterialization } from '../../worker-materialization/composition/composeWorkerMaterialization.js';

import {
  addNavigatorDependencies,
  composeGeneratedRuntimeMaterialization,
} from './composeGeneratedRuntimeMaterialization.js';
import type { CreateExpoProjectMaterializerInput } from './createExpoProjectMaterializer.js';
import { createManifestSource } from './createManifestSource.js';
import type { MaterializationFile } from './createMaterializationFileSystem.js';
import { createNavigatorMaterializationFiles } from './createNavigatorMaterializationFiles.js';
import { createScaffoldMaterializationFiles } from './createScaffoldMaterializationFiles.js';
import { createSocialManagerServerFiles } from './createSocialManagerServerFiles.js';
import type { prepareUwmMaterialization } from './prepareUwmMaterialization.js';
import { resolvePackageSource } from './resolvePackageSource.js';

/*** Produce every Runtime- and Navigator-owned file before content or target filesystem writes. */
export function createGeneratedExpoProjectFiles(
  preparedUwm: ReturnType<typeof prepareUwmMaterialization>,
  projectId: string,
  navigatorInput: CreateExpoProjectMaterializerInput['navigator'],
  targetEnvironment: string | undefined,
  socialManagerProductionServer: CreateExpoProjectMaterializerInput['socialManagerProductionServer'],
  socialManagerDeclarativeHost: CreateExpoProjectMaterializerInput['socialManagerDeclarativeHost'],
  hostExtensions: ExpoRuntimeGeneratedAppHostExtensions,
  componentRegistryEntries: CreateExpoProjectMaterializerInput['componentRegistryEntries'],
): readonly MaterializedFile[] {
  assertReleasedOwnerApis();
  const { generatedManifest, uwm } = preparedUwm;
  const socialManager = createSocialManagerServerFiles(
    generatedManifest,
    targetEnvironment,
    socialManagerProductionServer,
    projectId,
    socialManagerDeclarativeHost,
  );
  const { runtime, scaffold } = createRuntimeSources(
    generatedManifest,
    { ...socialManager.scaffoldOptions, ...hostExtensions },
    componentRegistryEntries,
  );
  return createOwnerPackageFiles({
    generatedManifest,
    projectId,
    navigatorInput,
    targetEnvironment,
    socialManager,
    socialManagerDeclarative: socialManagerDeclarativeHost !== undefined,
    runtime,
    scaffold,
    uwm,
  });
}

/*** Combine the resolved owner packages and their generated source inventories. */
function createOwnerPackageFiles(
  input: Readonly<{
    generatedManifest: AppManifest;
    navigatorInput: CreateExpoProjectMaterializerInput['navigator'];
    projectId: string;
    runtime: RuntimeGeneratedSources;
    scaffold: ReturnType<typeof createRuntimeSources>['scaffold'];
    socialManager: ReturnType<typeof createSocialManagerServerFiles>;
    socialManagerDeclarative: boolean;
    targetEnvironment: string | undefined;
    uwm: ReturnType<typeof prepareUwmMaterialization>['uwm'];
  }>,
): readonly MaterializedFile[] {
  const {
    generatedManifest,
    projectId,
    navigatorInput,
    targetEnvironment,
    socialManager,
    runtime,
    scaffold,
    uwm,
  } = input;
  const { navigatorBindings, packageSource } = composeGeneratedRuntimeMaterialization({
    callerBindings: navigatorInput.bindings,
    packageSource: resolvePackageSource(scaffold.files),
    runtimeBindings: runtime.navigatorBindings,
    runtimeDependencies: runtime.dependencies,
    socialManager: socialManager.files.length > 0,
    socialManagerDeclarative: input.socialManagerDeclarative,
    socialManagerProduction: socialManager.production,
    trustedUwmHost: uwm.length > 0,
  });
  const navigator = createNavigatorMaterializationFiles(
    generatedManifest,
    navigatorInput,
    navigatorBindings,
  );
  const app = applyWorkerMaterialization(
    generatedManifest,
    projectId,
    addNavigatorDependencies(packageSource, navigator.dependencies),
    targetEnvironment,
  );
  return assembleOwnerFiles(input, app, navigator);
}

/*** Retain each owner's generated files and reject collisions before any write. */
function assembleOwnerFiles(
  input: Parameters<typeof createOwnerPackageFiles>[0],
  app: ReturnType<typeof applyWorkerMaterialization>,
  navigator: ReturnType<typeof createNavigatorMaterializationFiles>,
): readonly MaterializedFile[] {
  const { generatedManifest, scaffold, runtime, socialManager, uwm } = input;
  return assertUniqueRelativePaths([
    ...createScaffoldMaterializationFiles(scaffold.files, app.packageSource),
    ...runtime.files,
    { relativePath: 'src/ankh.manifest.ts', source: createManifestSource(generatedManifest) },
    ...app.files,
    ...navigator.files,
    ...socialManager.files,
    ...uwm,
  ]);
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

type MaterializedFile = MaterializationFile;

type RuntimeGeneratedSources = Readonly<{
  dependencies: Readonly<Record<string, string>>;
  diagnostics: readonly Readonly<{ message: string; severity: 'error' | 'warning' }>[];
  files: readonly Readonly<{ relativePath: string; source: string }>[];
  navigatorBindings: NavigatorGenerationBindings;
}>;
