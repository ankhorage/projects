import { resolveExpoRuntimePlainExpoAppScaffold } from '@ankhorage/expo-runtime/generated-app';

import {
  createMaterializationFileSystem,
  type MaterializationFile,
} from './createMaterializationFileSystem.js';

/*** Inputs for materializing the released minimal universal Expo application scaffold. */
export interface MaterializePlainExpoAppInput {
  readonly targetDirectory: string;
  readonly project: PlainExpoAppIdentity;
}

/*** The caller-owned target and exact owner-generated file inventory for a plain Expo application. */
export interface PlainExpoAppMaterializationResult {
  readonly targetDirectory: string;
  readonly files: readonly string[];
}

/*** Materialize the released Runtime-owned plain Expo scaffold into an empty caller-owned directory. */
export async function materializePlainExpoAppAsync(
  input: MaterializePlainExpoAppInput,
): Promise<PlainExpoAppMaterializationResult> {
  const targetDirectory = await materializationFileSystem.assertEmptyTargetDirectoryAsync(
    input.targetDirectory,
  );
  const scaffold = ownerApi.resolveExpoRuntimePlainExpoAppScaffold(input.project);
  const { files } = scaffold;
  assertUniqueRelativePaths(files.map(({ relativePath }) => relativePath));
  await materializationFileSystem.writeFilesAsync(targetDirectory, files);
  return { targetDirectory, files: files.map(({ relativePath }) => relativePath) };
}

const materializationFileSystem = createMaterializationFileSystem();

const ownerApi = {
  resolveExpoRuntimePlainExpoAppScaffold: resolveExpoRuntimePlainExpoAppScaffold as unknown as (
    identity: PlainExpoAppIdentity,
  ) => Readonly<{ files: readonly MaterializationFile[] }>,
};

type PlainExpoAppIdentity = Readonly<{ name: string; slug: string; version: string }>;

/*** Reject duplicate paths emitted by one owner before any write can begin. */
function assertUniqueRelativePaths(paths: readonly string[]): void {
  if (new Set(paths).size !== paths.length) {
    throw new Error('An owner emitted duplicate generated file paths.');
  }
}
