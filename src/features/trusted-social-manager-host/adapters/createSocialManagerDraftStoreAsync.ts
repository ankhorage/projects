import { createHash, randomUUID } from 'node:crypto';
import { constants, lstat, mkdir, open } from 'node:fs/promises';
import { join } from 'node:path';

import { createKeyedAsyncMutex } from '@ankhorage/utility/concurrency';
import { isMissingPathError, writeJsonFileAtomic } from '@ankhorage/utility/node/fs';
import { isRecord } from '@ankhorage/utility/object';

import type {
  SocialManagerDraft,
  SocialManagerDraftContent,
  SocialManagerDraftDelete,
  SocialManagerDraftStore,
  SocialManagerDraftUpdate,
  SocialManagerScope,
} from '../../../types/socialManager.js';
import { readSocialManagerDraftContent } from '../domain/readSocialManagerDraftContent.js';

/***
 * Persist immutable draft revisions for one local development host.
 * The configured directory must be private and trusted. Assign it to one writer
 * process and one adapter instance; this is not a distributed database adapter.
 */
export async function createSocialManagerDraftStoreAsync(
  directory: string,
): Promise<SocialManagerDraftStore> {
  const root = join(directory, 'social-manager-drafts');
  await mkdir(root, { recursive: true, mode: 0o700 });
  const stat = await lstat(root);
  if (!stat.isDirectory() || (stat.mode & 0o077) !== 0) {
    throw new Error('Social Manager draft directory must be private.');
  }
  const mutations = createKeyedAsyncMutex<string>();
  return {
    createAsync: async (scope, content) => {
      const key = scopeKey(scope);
      return mutations.run(key, () => createDraftAsync(root, key, content));
    },
    deleteAsync: async (scope, id) => {
      const key = scopeKey(scope);
      return mutations.run(key, () => deleteDraftAsync(root, key, id));
    },
    listAsync: async (scope) => {
      const document = await readDocumentAsync(root, scopeKey(scope));
      const records = document.revisions.filter(
        (record) => !document.deletedIds.includes(record.id),
      );
      return Array.from(new Map(records.map((record) => [record.id, record])).values());
    },
    readAsync: async (scope, id, revision) => {
      const document = await readDocumentAsync(root, scopeKey(scope));
      if (revision === undefined && document.deletedIds.includes(id)) return undefined;
      const { revisions: records } = document;
      return records
        .filter(
          (record) => record.id === id && (revision === undefined || record.revision === revision),
        )
        .at(-1);
    },
    updateAsync: async (scope, id, expectedRevision, content) => {
      const key = scopeKey(scope);
      return mutations.run(key, () => updateDraftAsync(root, key, id, expectedRevision, content));
    },
    isMediaReferencedAsync: async (scope, mediaId) =>
      readRevisionsAsync(root, scopeKey(scope)).then((records) =>
        records.some((record) => hasMediaReference(record.content, mediaId)),
      ),
  };
}

/*** Tombstone only the editable projection while retaining every immutable revision. */
async function deleteDraftAsync(
  root: string,
  key: string,
  id: string,
): Promise<SocialManagerDraftDelete> {
  const document = await readDocumentAsync(root, key);
  if (!document.revisions.some((record) => record.id === id) || document.deletedIds.includes(id)) {
    return 'not-found';
  }
  await saveDocumentAsync(root, key, document.revisions, [...document.deletedIds, id]);
  return 'deleted';
}

/*** Append the first immutable revision within the serialized scope mutation. */
async function createDraftAsync(root: string, key: string, content: SocialManagerDraftContent) {
  const { revisions: records, deletedIds } = await readDocumentAsync(root, key);
  const now = new Date().toISOString();
  const draft = {
    id: randomUUID(),
    revision: 1,
    createdAt: now,
    updatedAt: now,
    content: requireContent(content),
  };
  await saveDocumentAsync(root, key, [...records, draft], deletedIds);
  return draft;
}

/*** Append an edit only when the caller's expected revision is still current. */
async function updateDraftAsync(
  root: string,
  key: string,
  id: string,
  expectedRevision: number,
  content: SocialManagerDraftContent,
): Promise<SocialManagerDraftUpdate> {
  const { revisions: records, deletedIds } = await readDocumentAsync(root, key);
  if (deletedIds.includes(id)) return { status: 'not-found' };
  const current = records.filter((record) => record.id === id).at(-1);
  if (!current) return { status: 'not-found' };
  if (current.revision !== expectedRevision) return { status: 'conflict' };
  const draft = {
    ...current,
    revision: current.revision + 1,
    updatedAt: new Date().toISOString(),
    content: requireContent(content),
  };
  await saveDocumentAsync(root, key, [...records, draft], deletedIds);
  return { status: 'updated', draft };
}

/*** Derive a filesystem-safe scope identity without using caller-controlled path segments. */
function scopeKey(scope: SocialManagerScope): string {
  const values = [scope.tenantId, scope.projectId, scope.environmentId];
  if (values.some((value) => !value.trim())) throw new Error('Social Manager scope is incomplete.');
  return createHash('sha256').update(JSON.stringify(values)).digest('hex');
}

/*** Reject malformed draft content before it can be persisted. */
function requireContent(content: SocialManagerDraftContent): SocialManagerDraftContent {
  const parsed = readSocialManagerDraftContent(content);
  if (!parsed) throw new Error('Invalid Social Manager draft content.');
  return parsed;
}

/*** Read an entire atomic scope document and fail closed on invalid persisted revisions. */
async function readRevisionsAsync(
  root: string,
  key: string,
): Promise<readonly SocialManagerDraft[]> {
  return (await readDocumentAsync(root, key)).revisions;
}

/*** Read append-only revisions and active-projection tombstones without losing historical content. */
async function readDocumentAsync(
  root: string,
  key: string,
): Promise<Readonly<{ deletedIds: readonly string[]; revisions: readonly SocialManagerDraft[] }>> {
  const path = join(root, `${key}.json`);
  try {
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      if (!(await handle.stat()).isFile()) throw new Error('Invalid Social Manager draft file.');
      const value: unknown = JSON.parse(await handle.readFile('utf8'));
      if (!isRecord(value) || value.scope !== key || !Array.isArray(value.revisions)) {
        throw new Error('Invalid Social Manager draft document.');
      }
      const records = value.revisions.map(readRevision);
      if (!records.every((record) => record !== undefined) || !hasSequentialRevisions(records)) {
        throw new Error('Invalid Social Manager draft revisions.');
      }
      const deletedIds = readDeletedIds(value.deletedIds);
      if (!deletedIds || deletedIds.some((id) => !records.some((record) => record.id === id))) {
        throw new Error('Invalid Social Manager draft document.');
      }
      return { revisions: records, deletedIds };
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (isMissingPathError(error)) return { revisions: [], deletedIds: [] };
    throw error;
  }
}

/*** Accept legacy revision documents while validating every newer tombstone identity. */
function readDeletedIds(value: unknown): readonly string[] | undefined {
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every((id) => typeof id === 'string' && id.trim()))
    return undefined;
  return new Set(value).size === value.length ? value : undefined;
}

/*** Validate every revision before returning any application data from persistence. */
function readRevision(value: unknown): SocialManagerDraft | undefined {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    !value.id.trim() ||
    typeof value.revision !== 'number' ||
    !Number.isSafeInteger(value.revision) ||
    value.revision < 1 ||
    typeof value.createdAt !== 'string' ||
    typeof value.updatedAt !== 'string'
  ) {
    return undefined;
  }
  const content = readSocialManagerDraftContent(value.content);
  return content
    ? {
        id: value.id,
        revision: value.revision,
        createdAt: value.createdAt,
        updatedAt: value.updatedAt,
        content,
      }
    : undefined;
}

/*** Verify an append-only revision sequence independently for every stored draft. */
function hasSequentialRevisions(records: readonly SocialManagerDraft[]): boolean {
  const previous = new Map<string, SocialManagerDraft>();
  return records.every((record) => {
    const prior = previous.get(record.id);
    if (record.revision !== (prior?.revision ?? 0) + 1) return false;
    if (prior && prior.createdAt !== record.createdAt) return false;
    previous.set(record.id, record);
    return true;
  });
}

/*** Preserve media referenced by any immutable draft revision, including already approved revisions. */
function hasMediaReference(content: SocialManagerDraftContent, mediaId: string): boolean {
  return (
    content.mediaIds.includes(mediaId) ||
    content.destinations.some((destination) => destination.mediaIds.includes(mediaId))
  );
}

/*** Atomically persist all revisions under the server-owned scope. */
async function saveDocumentAsync(
  root: string,
  key: string,
  revisions: readonly SocialManagerDraft[],
  deletedIds: readonly string[],
): Promise<void> {
  await writeJsonFileAtomic(join(root, `${key}.json`), { scope: key, revisions, deletedIds });
}
