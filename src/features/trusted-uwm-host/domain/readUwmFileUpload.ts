import { Buffer } from 'node:buffer';

import { isRecord } from '@ankhorage/utility/object';

import { UWM_FILE_EXTENSIONS, UWM_FILE_UPLOAD_POLICY } from '../constants/uwmHost.js';

/*** Decode one bounded, canonical base64 upload of an accepted media type. */
export function readUwmFileUpload(
  value: unknown,
): Readonly<{ bytes: Uint8Array; contentType: string; name?: string }> | undefined {
  if (!isRecord(value) || typeof value.contentType !== 'string') return undefined;
  const { base64, contentType, name } = value;
  if (!Object.hasOwn(UWM_FILE_EXTENSIONS, contentType) || typeof base64 !== 'string') {
    return undefined;
  }
  if (name !== undefined && !isFileName(name)) return undefined;
  if (base64.length > UWM_FILE_UPLOAD_POLICY.maximumRequestBodyByteLength) return undefined;
  const bytes = Buffer.from(base64, 'base64');
  // Re-encoding rejects every non-canonical form that the lenient decoder would accept.
  if (bytes.toString('base64') !== base64) return undefined;
  if (
    bytes.byteLength === 0 ||
    bytes.byteLength > UWM_FILE_UPLOAD_POLICY.maximumDecodedByteLength
  ) {
    return undefined;
  }
  return { bytes: new Uint8Array(bytes), contentType, ...(name === undefined ? {} : { name }) };
}

/*** Accept a bounded display name without control characters. */
function isFileName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= 255 &&
    !/[\r\n]/u.test(value)
  );
}
