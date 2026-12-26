import type { UwmHostContext, UwmHostHandlers } from '../../../types/uwmHost.js';
import type { createUwmPrivateFiles } from '../adapters/createUwmPrivateFiles.js';
import { UWM_HOST_OPERATIONS } from '../constants/uwmOperations.js';
import { readUwmFileUpload } from '../domain/readUwmFileUpload.js';
import { readUwmRows } from '../utils/readUwmRows.js';
import { uwmResponse } from '../utils/uwmResponse.js';

/*** Bind private uploads and record-scoped signed downloads. */
export function createUwmFileOperations(
  context: UwmHostContext,
  files: ReturnType<typeof createUwmPrivateFiles>,
): UwmHostHandlers {
  return {
    [UWM_HOST_OPERATIONS.upload.id]: async (request, caller) => {
      const upload = readUwmFileUpload(request.body);
      if (!upload) return uwmResponse(400, 'invalid_file');
      const reference = await files.uploadAsync(upload, caller.actorId);
      return reference
        ? { status: 201, body: { data: reference } }
        : uwmResponse(502, 'storage_failed');
    },
    [UWM_HOST_OPERATIONS.download.id]: async (request, caller) => {
      const { uri } = request.query;
      if (typeof uri !== 'string' || !files.owns(uri)) return uwmResponse(404, 'file_not_found');
      // A file is downloadable only through a record the caller may list and see.
      for (const operationId of context.listOperationsWithField('uri')) {
        const response = await context.invokeAsync(caller, {
          operationId,
          query: { 'filter[uri]': uri },
        });
        if (response.status !== 200 || readUwmRows(response).length === 0) continue;
        const download = await files.signAsync(uri);
        return download
          ? { body: { data: download }, headers: { 'cache-control': 'private, no-store' } }
          : uwmResponse(502, 'storage_failed');
      }
      return uwmResponse(404, 'file_not_found');
    },
  };
}
