import { Buffer } from 'node:buffer';

import type { ApiHandler } from '@ankhorage/api';
import { isRecord } from '@ankhorage/utility/object';

import type { SocialManagerCaller, SocialManagerMediaStore } from '../../../types/socialManager.js';
import { SOCIAL_MANAGER_MEDIA_UPLOAD_POLICY } from '../constants/mediaUpload.js';

type MediaOperation = Readonly<{
  handler: ApiHandler;
  intent: 'create' | 'delete' | 'read';
  method: 'DELETE' | 'GET' | 'POST';
}>;

export type SocialManagerMediaHostDependencies = Readonly<{
  store: SocialManagerMediaStore;
  isReferencedAsync: (caller: SocialManagerCaller, mediaId: string) => Promise<boolean>;
}>;

/*** Bind immutable caller-owned media operations to authenticated HTTP delivery. */
export function createSocialManagerMediaOperations(
  input: SocialManagerMediaHostDependencies,
  callerOf: (request: Parameters<ApiHandler>[0]) => SocialManagerCaller | undefined,
): Readonly<Record<string, MediaOperation>> {
  return {
    'projects.social.media.upload': createOperation((request) =>
      uploadMediaAsync(input, callerOf(request), request.body),
    ),
    'projects.social.media.list': readOperation((request) =>
      listMediaAsync(input, callerOf(request)),
    ),
    'projects.social.media.read': readOperation((request) =>
      readMediaAsync(input, callerOf(request), request.params.mediaId),
    ),
    'projects.social.media.content': readOperation((request) =>
      readMediaContentAsync(input, callerOf(request), request.params.mediaId),
    ),
    'projects.social.media.remove': deleteOperation((request) =>
      removeMediaAsync(input, callerOf(request), request.params.mediaId),
    ),
  };
}

/*** Persist a bounded base64 upload without accepting client-supplied media identity. */
async function uploadMediaAsync(
  input: SocialManagerMediaHostDependencies,
  caller: SocialManagerCaller | undefined,
  value: unknown,
) {
  const upload = readUpload(value);
  if (!caller || !upload) return invalidResponse();
  try {
    return { status: 201, body: await input.store.uploadAsync(caller, upload) };
  } catch {
    return invalidResponse();
  }
}

/*** List redaction-safe immutable media metadata for the authenticated caller. */
async function listMediaAsync(
  input: SocialManagerMediaHostDependencies,
  caller: SocialManagerCaller | undefined,
) {
  return caller ? { body: await input.store.listAsync(caller) } : missingResponse();
}

/*** Resolve exactly one immutable media metadata record in the caller's scope. */
async function readMediaAsync(
  input: SocialManagerMediaHostDependencies,
  caller: SocialManagerCaller | undefined,
  mediaId: string | undefined,
) {
  const media = caller && mediaId ? await input.store.readAsync(caller, mediaId) : undefined;
  return media ? { body: media } : missingResponse();
}

/*** Deliver immutable media bytes only after the host has authenticated the caller scope. */
async function readMediaContentAsync(
  input: SocialManagerMediaHostDependencies,
  caller: SocialManagerCaller | undefined,
  mediaId: string | undefined,
) {
  const item = caller && mediaId ? await input.store.loadAsync(caller, mediaId) : undefined;
  return item
    ? {
        body: item.bytes,
        headers: {
          'cache-control': 'private, no-store',
          'content-type': item.media.contentType,
          'x-content-type-options': 'nosniff',
        },
      }
    : missingResponse();
}

/*** Remove media only when no immutable draft or retained publication reference requires it. */
async function removeMediaAsync(
  input: SocialManagerMediaHostDependencies,
  caller: SocialManagerCaller | undefined,
  mediaId: string | undefined,
) {
  if (!caller || !mediaId) return missingResponse();
  const result = await input.store.removeAsync(caller, mediaId, (media) =>
    input.isReferencedAsync(caller, media.mediaId),
  );
  return result === 'removed'
    ? { status: 204 }
    : result === 'referenced'
      ? { status: 409, body: { error: { code: 'social_media_referenced' } } }
      : missingResponse();
}

/*** Decode only canonical nonempty base64 JSON input before durable media validation. */
function readUpload(value: unknown) {
  if (
    !isRecord(value) ||
    typeof value.contentType !== 'string' ||
    typeof value.base64 !== 'string' ||
    (value.name !== undefined && (typeof value.name !== 'string' || !isMediaName(value.name)))
  )
    return undefined;
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value.base64))
    return undefined;
  if (
    decodedBase64ByteLength(value.base64) >
    SOCIAL_MANAGER_MEDIA_UPLOAD_POLICY.maximumDecodedByteLength
  )
    return undefined;
  const bytes = new Uint8Array(Buffer.from(value.base64, 'base64'));
  return bytes.byteLength > 0
    ? {
        contentType: value.contentType,
        bytes,
        ...(typeof value.name === 'string' ? { name: value.name } : {}),
      }
    : undefined;
}

/*** Determine decoded byte length after canonical base64 validation without allocating the upload. */
function decodedBase64ByteLength(value: string): number {
  return (value.length / 4) * 3 - (value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0);
}

/*** Accept a bounded display name without allowing control characters into durable metadata. */
function isMediaName(value: string): boolean {
  return value.trim().length > 0 && value.length <= 255 && !/[\r\n]/u.test(value);
}

/*** Declare a canonical immutable-media read operation. */
function readOperation(handler: ApiHandler): MediaOperation {
  return { intent: 'read', method: 'GET', handler };
}

/*** Declare a canonical immutable-media upload operation. */
function createOperation(handler: ApiHandler): MediaOperation {
  return { intent: 'create', method: 'POST', handler };
}

/*** Declare a canonical immutable-media removal operation. */
function deleteOperation(handler: ApiHandler): MediaOperation {
  return { intent: 'delete', method: 'DELETE', handler };
}

/*** Return a stable request validation response without echoing untrusted media data. */
function invalidResponse() {
  return { status: 400, body: { error: { code: 'invalid_social_media' } } };
}

/*** Hide media existence outside the authenticated caller scope. */
function missingResponse() {
  return { status: 404, body: { error: { code: 'social_media_not_found' } } };
}
