import { isAppManifest } from '@ankhorage/contracts';
import { isDeepEqual, isRecord } from '@ankhorage/utility/object';

import type { Project } from '../../../types/projects.js';

/*** Validate the canonical portable project representation shared by every persistence provider. */
export function isProject(value: unknown): value is Project {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.createdAt === 'string' &&
    typeof value.updatedAt === 'string' &&
    isProjectManifest(value.manifest)
  );
}

/*** Validate persisted manifest draft and revision invariants. */
function isProjectManifest(value: unknown): boolean {
  if (!isRecord(value) || !Array.isArray(value.revisions)) return false;
  const { revisions, draft } = value;
  const ids = new Set<string>();
  const areRevisionsValid = revisions.every(
    (revision) =>
      isRecord(revision) &&
      typeof revision.id === 'string' &&
      typeof revision.savedAt === 'string' &&
      isAppManifest(revision.manifest) &&
      !ids.has(revision.id) &&
      (ids.add(revision.id), true),
  );
  if (
    !areRevisionsValid ||
    (draft === null && revisions.length > 0) ||
    (draft !== null && !isRecord(draft))
  ) {
    return false;
  }
  return (
    draft === null ||
    (typeof draft.revisionId === 'string' &&
      typeof draft.savedAt === 'string' &&
      isAppManifest(draft.manifest) &&
      revisions.some(
        (revision) =>
          isRecord(revision) &&
          revision.id === draft.revisionId &&
          revision.savedAt === draft.savedAt &&
          isDeepEqual(revision.manifest, draft.manifest),
      ))
  );
}
