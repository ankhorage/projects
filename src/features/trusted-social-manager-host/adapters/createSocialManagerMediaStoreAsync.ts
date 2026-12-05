import { createHash, randomUUID } from 'node:crypto';
import { constants, lstat, mkdir, open, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { createKeyedAsyncMutex } from '@ankhorage/utility/concurrency';
import { isMissingPathError, writeJsonFileAtomic } from '@ankhorage/utility/node/fs';
import { isRecord } from '@ankhorage/utility/object';

import type {
  SocialManagerCaller,
  SocialManagerMedia,
  SocialManagerMediaStore,
  SocialManagerMediaUpload,
} from '../../../types/socialManager.js';

type StoredMedia = Omit<SocialManagerMedia, 'name'> &
  Readonly<{
    name?: string;
    tenantId: string;
    projectId: string;
    environmentId: string;
    actorId: string;
  }>;
type StoredDocument = Readonly<{
  version: 1;
  scope: string;
  media: readonly StoredMedia[];
}>;
type ValidatedUpload = Readonly<{
  name?: string;
  kind: SocialManagerMedia['kind'];
  contentType: string;
  byteLength: number;
  bytes: Uint8Array;
}>;

const maximumByteLength = 2_000_000_000;

/***
 * Persist immutable caller-owned Social media for one private local host directory.
 * Media identifiers contain both a server-derived scope hash and content hash, so they
 * remain stable across restarts without making mutable filenames part of publication state.
 */
export async function createSocialManagerMediaStoreAsync(
  directory: string,
): Promise<SocialManagerMediaStore> {
  const root = join(directory, 'social-manager-media');
  await mkdir(root, { recursive: true, mode: 0o700 });
  await requirePrivateDirectoryAsync(root, 'Social Manager media directory');
  const mutations = createKeyedAsyncMutex<string>();
  return {
    uploadAsync: async (caller, upload) => {
      const key = callerKey(caller);
      return mutations.run(key, () => uploadAsync(root, key, caller, upload));
    },
    listAsync: async (caller) =>
      (await readDocumentAsync(root, callerKey(caller))).media.map(toMedia),
    readAsync: async (caller, mediaId) =>
      findMedia(await readDocumentAsync(root, callerKey(caller)), mediaId)
        .map(toMedia)
        .at(0),
    loadAsync: async (caller, mediaId) => loadAsync(root, callerKey(caller), mediaId),
    readForPublicationAsync: async ({ tenantId, actorId, mediaId }) =>
      readForPublicationAsync(root, tenantId, actorId, mediaId),
    removeAsync: async (caller, mediaId, isReferencedAsync) => {
      const key = callerKey(caller);
      return mutations.run(key, () => removeAsync(root, key, mediaId, isReferencedAsync));
    },
  };
}

/*** Store a new content-addressed object or return the existing immutable record. */
async function uploadAsync(
  root: string,
  key: string,
  caller: SocialManagerCaller,
  upload: SocialManagerMediaUpload,
): Promise<SocialManagerMedia> {
  const content = readUpload(upload);
  const document = await readDocumentAsync(root, key);
  const mediaId = createMediaId(key, content.bytes);
  const existing = findMedia(document, mediaId).at(0);
  if (existing) {
    if (existing.contentType !== content.contentType || existing.kind !== content.kind)
      throw new Error('Social Manager media content metadata is immutable.');
    return toMedia(existing);
  }
  const record: StoredMedia = {
    ...content,
    mediaId,
    createdAt: new Date().toISOString(),
    ...caller,
  };
  const directory = mediaDirectory(root, key);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await requirePrivateDirectoryAsync(directory, 'Social Manager media scope directory');
  await writeContentAtomicAsync(join(directory, `${mediaId}.bin`), content.bytes);
  await saveDocumentAsync(root, key, { ...document, media: [...document.media, record] });
  return toMedia(record);
}

/*** Load exact caller-scoped immutable bytes after validating the persisted metadata. */
async function loadAsync(
  root: string,
  key: string,
  mediaId: string,
): Promise<Readonly<{ media: SocialManagerMedia; bytes: Uint8Array }> | undefined> {
  const record = findMedia(await readDocumentAsync(root, key), mediaId).at(0);
  if (!record) return undefined;
  const bytes = await readContentAsync(join(mediaDirectory(root, key), `${mediaId}.bin`));
  if (!bytes || createMediaId(key, bytes) !== mediaId || bytes.byteLength !== record.byteLength)
    throw new Error('Social Manager media content is unavailable or has changed.');
  return { media: toMedia(record), bytes };
}

/*** Resolve publication metadata only when the opaque reference still names its original actor. */
async function readForPublicationAsync(
  root: string,
  tenantId: string,
  actorId: string,
  mediaId: string,
): Promise<SocialManagerMedia | undefined> {
  const key = scopeKeyFromMediaId(mediaId);
  if (!key) return undefined;
  const record = findMedia(await readDocumentAsync(root, key), mediaId).at(0);
  return record?.tenantId === tenantId && record.actorId === actorId ? toMedia(record) : undefined;
}

/*** Delete bytes only after the caller has proved no immutable draft revision retains the reference. */
async function removeAsync(
  root: string,
  key: string,
  mediaId: string,
  isReferencedAsync: (media: SocialManagerMedia) => Promise<boolean>,
): Promise<'removed' | 'not-found' | 'referenced'> {
  const document = await readDocumentAsync(root, key);
  const record = findMedia(document, mediaId).at(0);
  if (!record) return 'not-found';
  if (await isReferencedAsync(toMedia(record))) return 'referenced';
  await saveDocumentAsync(root, key, {
    ...document,
    media: document.media.filter((candidate) => candidate.mediaId !== mediaId),
  });
  await unlink(join(mediaDirectory(root, key), `${mediaId}.bin`)).catch((error: unknown) => {
    if (!isMissingPathError(error)) throw error;
  });
  return 'removed';
}

/*** Validate the bounded binary upload shape before it can become durable application state. */
function readUpload(upload: SocialManagerMediaUpload): ValidatedUpload {
  const kind = mediaKind(upload.contentType);
  if (
    !kind ||
    (upload.name !== undefined && !isMediaName(upload.name)) ||
    !(upload.bytes instanceof Uint8Array) ||
    upload.bytes.byteLength === 0 ||
    upload.bytes.byteLength > maximumByteLength
  ) {
    throw new Error('Invalid Social Manager media upload.');
  }
  return {
    ...(upload.name === undefined ? {} : { name: upload.name }),
    kind,
    contentType: upload.contentType,
    byteLength: upload.bytes.byteLength,
    bytes: upload.bytes,
  };
}

/*** Classify only media forms accepted by at least one configured Social provider. */
function mediaKind(contentType: string): SocialManagerMedia['kind'] | undefined {
  return ['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(contentType)
    ? 'image'
    : ['video/mp4', 'video/quicktime'].includes(contentType)
      ? 'video'
      : undefined;
}

/*** Accept a bounded display name without allowing control characters into durable metadata. */
function isMediaName(value: string): boolean {
  return value.trim().length > 0 && value.length <= 255 && !/[\r\n]/u.test(value);
}

/*** Derive a stable opaque reference from the trusted scope and immutable content bytes. */
function createMediaId(key: string, bytes: Uint8Array): string {
  return `media-${key}-${createHash('sha256').update(bytes).digest('hex')}`;
}

/*** Accept only references generated by this adapter before using their embedded scope key. */
function scopeKeyFromMediaId(mediaId: string): string | undefined {
  const match = /^media-([a-f0-9]{64})-[a-f0-9]{64}$/.exec(mediaId);
  return match?.[1];
}

/*** Keep scope filenames independent from all caller-controlled path segments. */
function callerKey(caller: SocialManagerCaller): string {
  const values = [caller.tenantId, caller.projectId, caller.environmentId, caller.actorId];
  if (values.some((value) => !value.trim())) throw new Error('Social Manager scope is incomplete.');
  return createHash('sha256').update(JSON.stringify(values)).digest('hex');
}

/*** Read a private scope document and fail closed on malformed immutable media records. */
async function readDocumentAsync(root: string, key: string): Promise<StoredDocument> {
  const path = join(mediaDirectory(root, key), 'media.json');
  try {
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      if (!(await handle.stat()).isFile())
        throw new Error('Invalid Social Manager media document.');
      const value: unknown = JSON.parse(await handle.readFile('utf8'));
      if (!isDocument(value, key)) throw new Error('Invalid Social Manager media document.');
      return value;
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (isMissingPathError(error)) return { version: 1, scope: key, media: [] };
    throw error;
  }
}

/*** Atomically retain all immutable media metadata for one trusted scope. */
async function saveDocumentAsync(
  root: string,
  key: string,
  document: StoredDocument,
): Promise<void> {
  await writeJsonFileAtomic(join(mediaDirectory(root, key), 'media.json'), document);
}

/*** Write bytes through a private temporary path so a restart never observes a partial object. */
async function writeContentAtomicAsync(path: string, bytes: Uint8Array): Promise<void> {
  const temporary = `${path}.${randomUUID()}.tmp`;
  await writeFile(temporary, bytes, { mode: 0o600, flag: 'wx' });
  await rename(temporary, path).catch(async (error: unknown) => {
    await unlink(temporary).catch(() => undefined);
    throw error;
  });
}

/*** Read only a regular no-follow content object from the private server-owned directory. */
async function readContentAsync(path: string): Promise<Uint8Array | undefined> {
  try {
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      if (!(await handle.stat()).isFile()) throw new Error('Invalid Social Manager media object.');
      return new Uint8Array(await handle.readFile());
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (isMissingPathError(error)) return undefined;
    throw error;
  }
}

/*** Require directories to remain private before storing credentials-adjacent media content. */
async function requirePrivateDirectoryAsync(path: string, description: string): Promise<void> {
  const stat = await lstat(path);
  if (!stat.isDirectory() || (stat.mode & 0o077) !== 0)
    throw new Error(`${description} must be private.`);
}

/*** Match one opaque identifier without accepting prefix or path traversal variants. */
function findMedia(document: StoredDocument, mediaId: string): readonly StoredMedia[] {
  return isMediaId(mediaId) ? document.media.filter((media) => media.mediaId === mediaId) : [];
}

/*** Project durable metadata without disclosing scope ownership details. */
function toMedia(media: StoredMedia): SocialManagerMedia {
  const { mediaId, kind, contentType, byteLength, createdAt } = media;
  return {
    mediaId,
    name: media.name ?? defaultMediaName(kind, contentType),
    kind,
    contentType,
    byteLength,
    createdAt,
  };
}

/*** Derive a stable display name for immutable records created before callers supplied one. */
function defaultMediaName(kind: SocialManagerMedia['kind'], contentType: string): string {
  const subtype = contentType.split('/').at(1)?.toUpperCase() ?? 'MEDIA';
  return `${kind === 'image' ? 'Image' : 'Video'} upload (${subtype})`;
}

/*** Validate the persisted envelope and every immutable media record before returning it. */
function isDocument(value: unknown, key: string): value is StoredDocument {
  return (
    isRecord(value) &&
    value.version === 1 &&
    value.scope === key &&
    Array.isArray(value.media) &&
    value.media.every((media) => isStoredMedia(media, key))
  );
}

/*** Validate immutable media metadata and bind its identifier to the persisted scope key. */
function isStoredMedia(value: unknown, key: string): value is StoredMedia {
  return (
    isRecord(value) &&
    isMediaId(value.mediaId) &&
    scopeKeyFromMediaId(value.mediaId) === key &&
    isMediaMetadata(value) &&
    typeof value.tenantId === 'string' &&
    typeof value.projectId === 'string' &&
    typeof value.environmentId === 'string' &&
    typeof value.actorId === 'string'
  );
}

/*** Validate the immutable provider-neutral portion of one persisted media record. */
function isMediaMetadata(value: Record<string, unknown>): boolean {
  return (
    (value.kind === 'image' || value.kind === 'video') &&
    typeof value.contentType === 'string' &&
    mediaKind(value.contentType) === value.kind &&
    typeof value.byteLength === 'number' &&
    Number.isSafeInteger(value.byteLength) &&
    value.byteLength > 0 &&
    value.byteLength <= maximumByteLength &&
    typeof value.createdAt === 'string' &&
    (value.name === undefined || (typeof value.name === 'string' && isMediaName(value.name)))
  );
}

/*** Keep object filenames confined to opaque hashes generated by this adapter. */
function isMediaId(value: unknown): value is string {
  return typeof value === 'string' && /^media-[a-f0-9]{64}-[a-f0-9]{64}$/.test(value);
}

/*** Map server-derived scope hashes into the one private media directory tree. */
function mediaDirectory(root: string, key: string): string {
  return join(root, key);
}
