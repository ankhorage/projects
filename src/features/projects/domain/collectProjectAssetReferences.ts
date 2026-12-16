import { isRecord } from '@ankhorage/utility/object';

import type { Project } from '../../../types/projects.js';
import type { ProjectAssetReference } from '../../../types/projectTransfer.js';

/*** Collect the unique storage assets referenced by every immutable revision of a project. */
export function collectProjectAssetReferences(project: Project): readonly ProjectAssetReference[] {
  const unique = new Map(
    project.manifest.revisions
      .flatMap((revision) => findAssetReferences(revision.manifest))
      .map(
        (reference) =>
          [
            `${reference.storageId ?? ''}\u0000${reference.bucket}\u0000${reference.path}`,
            reference,
          ] as const,
      ),
  );
  return [...unique.values()];
}

/*** Find stable storage references (`kind: 'storage'` with a bucket and path) in any manifest value. */
function findAssetReferences(value: unknown): readonly ProjectAssetReference[] {
  if (Array.isArray(value)) return value.flatMap(findAssetReferences);
  if (!isRecord(value)) return [];
  const own =
    value.kind === 'storage' && typeof value.bucket === 'string' && typeof value.path === 'string'
      ? [
          {
            bucket: value.bucket,
            path: value.path,
            ...(typeof value.storageId === 'string' ? { storageId: value.storageId } : {}),
          },
        ]
      : [];
  return [...own, ...Object.values(value).flatMap(findAssetReferences)];
}
