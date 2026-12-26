import { createHash } from 'node:crypto';

import type { UwmFileReference, UwmFileStorage, UwmScope } from '../../../types/uwm.js';
import {
  UWM_FILE_EXTENSIONS,
  UWM_FILE_UPLOAD_POLICY,
  UWM_FILE_URI_PREFIX,
} from '../constants/uwmHost.js';

/*** Store content-addressed private objects under one server-derived project scope. */
export function createUwmPrivateFiles(storage: UwmFileStorage, scope: UwmScope) {
  const scopeKey = createHash('sha256')
    .update(JSON.stringify([scope.tenantId, scope.projectId, scope.environmentId]))
    .digest('hex');
  const scopePrefix = `${UWM_FILE_URI_PREFIX}${scopeKey}/`;
  const target = storage.storageId === undefined ? {} : { storageId: storage.storageId };
  return {
    /*** Tell whether a reference was issued for this project scope. */
    owns(uri: string): boolean {
      return (
        uri.startsWith(scopePrefix) && /^[a-f0-9]{64}\.[a-z]+$/u.test(uri.slice(scopePrefix.length))
      );
    },
    /*** Persist the unchanged bytes and report success only when storage accepted them. */
    uploadAsync: (file: UwmUpload, actorId: string) =>
      uploadAsync(storage, target, scopePrefix, scopeKey, file, actorId),
    /*** Sign one owned reference; an adapter that only offers public access is refused. */
    signAsync: (uri: string) =>
      signAsync(storage, target, `uwm/${scopeKey}/${uri.slice(scopePrefix.length)}`),
  };
}

type UwmUpload = Readonly<{ bytes: Uint8Array; contentType: string; name?: string }>;

/*** Upload under a name derived from the content, so a repeated upload is the same object. */
async function uploadAsync(
  storage: UwmFileStorage,
  target: Readonly<{ storageId?: string }>,
  scopePrefix: string,
  scopeKey: string,
  file: UwmUpload,
  actorId: string,
): Promise<undefined | UwmFileReference> {
  const checksum = createHash('sha256').update(file.bytes).digest('hex');
  const name = `${checksum}.${UWM_FILE_EXTENSIONS[file.contentType] ?? 'bin'}`;
  const result = await storage.adapter.upload({
    ...target,
    bucket: storage.bucket,
    path: `uwm/${scopeKey}/${name}`,
    body: file.bytes,
    contentType: file.contentType,
    cacheControl: 'private, no-store',
    upsert: true,
  });
  if (!result.ok) return undefined;
  return {
    uri: `${scopePrefix}${name}`,
    checksum: `sha256:${checksum}`,
    media_type: file.contentType,
    byte_length: file.bytes.byteLength,
    ...(file.name === undefined ? {} : { file_name: file.name }),
    uploaded_by: actorId,
    uploaded_at: new Date().toISOString(),
  };
}

/*** Ask for a short-lived signed address and accept nothing else. */
async function signAsync(
  storage: UwmFileStorage,
  target: Readonly<{ storageId?: string }>,
  path: string,
) {
  const result = await storage.adapter.resolve({
    ...target,
    bucket: storage.bucket,
    path,
    access: 'signed',
    expiresInSeconds: UWM_FILE_UPLOAD_POLICY.signedDownloadSeconds,
  });
  if (!result.ok || result.data.asset.access !== 'signed') return undefined;
  const { url, expiresAt } = result.data.asset;
  return { url, ...(expiresAt === undefined ? {} : { expires_at: expiresAt }) };
}
