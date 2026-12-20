import { APP_CATEGORIES, isAppManifest } from '@ankhorage/contracts';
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
    isProjectTemplateSelector(value.template) &&
    isProjectManifest(value.manifest)
  );
}

/** Accept legacy Projects with no provenance while validating every persisted selector that exists. */
function isProjectTemplateSelector(value: unknown): boolean {
  if (value === undefined) return true;
  if (
    !isRecord(value) ||
    typeof value.category !== 'string' ||
    typeof value.slug !== 'string' ||
    typeof value.selector !== 'string'
  ) {
    return false;
  }
  return (
    APP_CATEGORIES.includes(value.category as (typeof APP_CATEGORIES)[number]) &&
    value.selector === `${value.category}/${value.slug}`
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
