import type { AppManifest } from '@ankhorage/contracts';

/*** Serialize the immutable manifest as one JSON literal so generated source stays bounded and parser-safe. */
export function createManifestSource(manifest: AppManifest): string {
  const serializedManifest = JSON.stringify(manifest)
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
  return `import type { AppManifest } from '@ankhorage/contracts';\n\nexport default JSON.parse(${JSON.stringify(serializedManifest)}) as AppManifest;\n`;
}
