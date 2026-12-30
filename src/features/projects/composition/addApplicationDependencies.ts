import type { MaterializationFile } from './createMaterializationFileSystem.js';
import { resolvePackageSource } from './resolvePackageSource.js';

/*** Declare application-owned packages in the generated manifest without replacing a generated range. */
export function addApplicationDependencies(
  files: readonly MaterializationFile[],
  applicationDependencies: Readonly<Record<string, string>> | undefined,
): readonly MaterializationFile[] {
  if (applicationDependencies === undefined) return files;
  const packageJson = JSON.parse(resolvePackageSource(files)) as Readonly<{
    dependencies?: Readonly<Record<string, string>>;
    devDependencies?: Readonly<Record<string, string>>;
  }>;
  assertNoConflictingRanges(packageJson.dependencies, applicationDependencies);
  assertNoConflictingRanges(packageJson.devDependencies, applicationDependencies);
  const source = `${JSON.stringify(
    {
      ...packageJson,
      dependencies: { ...packageJson.dependencies, ...applicationDependencies },
    },
    null,
    2,
  )}\n`;
  return files.map((file) =>
    file.relativePath === 'package.json' ? { relativePath: file.relativePath, source } : file,
  );
}

/*** Reject an application range that differs from the range the generated application already declares. */
function assertNoConflictingRanges(
  generated: Readonly<Record<string, string>> = {},
  applicationDependencies: Readonly<Record<string, string>>,
): void {
  for (const [packageName, range] of Object.entries(generated)) {
    const applicationEntry = Object.entries(applicationDependencies).find(
      ([name]) => name === packageName,
    );
    if (applicationEntry !== undefined && applicationEntry[1] !== range) {
      throw new Error(
        `Application dependency '${packageName}' range '${applicationEntry[1]}' conflicts with the generated range '${range}'.`,
      );
    }
  }
}
