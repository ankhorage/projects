/*** Replace only the scaffold package manifest with the fully composed generated application manifest. */
export function createScaffoldMaterializationFiles(
  files: readonly Readonly<{ relativePath: string; source: string }>[],
  packageSource: string,
): readonly Readonly<{ relativePath: string; source: string }>[] {
  return files.map((file) => ({
    relativePath: file.relativePath,
    source: file.relativePath === 'package.json' ? packageSource : file.source,
  }));
}
