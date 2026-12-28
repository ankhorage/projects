/*** Read the generated application package source, or an empty source when the scaffold has none. */
export function resolvePackageSource(
  files: readonly Readonly<{ relativePath: string; source: string | Uint8Array }>[],
): string {
  const source = files.find(({ relativePath }) => relativePath === 'package.json')?.source;
  return typeof source === 'string' ? source : '';
}
