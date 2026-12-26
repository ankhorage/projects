import type { ApiResponse } from '@ankhorage/api';
import type { DbFieldDefinition } from '@ankhorage/contracts/db';
import { parseCsv, readXlsxAsync } from '@ankhorage/utility/tabular';

import type {
  UwmCaller,
  UwmFileReference,
  UwmLabImportError,
  UwmRecord,
} from '../../../types/uwm.js';
import type { UwmHostContext, UwmHostHandlers } from '../../../types/uwmHost.js';
import type { createUwmPrivateFiles } from '../adapters/createUwmPrivateFiles.js';
import { UWM_HOST_OPERATIONS } from '../constants/uwmOperations.js';
import { readUwmFileUpload } from '../domain/readUwmFileUpload.js';
import { readUwmLabRows } from '../domain/readUwmLabRows.js';
import { uwmResponse } from '../utils/uwmResponse.js';

const CREATE_OPERATION = 'lab_result.create';
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/***
 * Import laboratory rows through the declared insert operation. Every row is validated and
 * authorized before the first write, the original file is preserved and each record names it.
 * Rejections expose `error.rejected_rows`; partial writes expose `error.imported_count` and
 * `error.failed_row` while preserving the existing detailed response fields.
 */
export function createUwmLabImportOperation(
  context: UwmHostContext,
  files: ReturnType<typeof createUwmPrivateFiles>,
): UwmHostHandlers {
  return {
    [UWM_HOST_OPERATIONS.labImport.id]: async (request, caller) => {
      if (!context.isGranted(caller, CREATE_OPERATION)) return uwmResponse(403, 'forbidden');
      const upload = readUwmFileUpload(request.body);
      if (!upload || (upload.contentType !== 'text/csv' && upload.contentType !== XLSX_TYPE)) {
        return uwmResponse(400, 'invalid_file');
      }
      const table =
        upload.contentType === 'text/csv'
          ? readCsv(upload.bytes)
          : await readXlsxAsync(upload.bytes);
      if (!table.ok) return rejected([{ row: 1, message: table.error.message }]);
      const fields = context.fieldsOf(CREATE_OPERATION);
      const { rows, errors } = readUwmLabRows(table.data, fields);
      if (errors.length > 0) return rejected(errors);

      const file = await files.uploadAsync(upload, caller.actorId);
      if (!file) return uwmResponse(502, 'storage_failed');
      const records = rows.map(({ row, record }) => ({
        row,
        body: withImportSource(record, fields, {
          file_uri: file.uri,
          checksum: file.checksum,
          ...(file.file_name === undefined ? {} : { file_name: file.file_name }),
          row,
        }),
      }));
      return writeRowsAsync(context, caller, file, records);
    },
  };
}

/*** Validate every row without writing, then insert and report exactly how far it got. */
async function writeRowsAsync(
  context: UwmHostContext,
  caller: UwmCaller,
  file: UwmFileReference,
  records: readonly Readonly<{ body: UwmRecord; row: number }>[],
) {
  const invalid: UwmLabImportError[] = [];
  for (const { row, body } of records) {
    const request = { operationId: CREATE_OPERATION, body };
    const checked = await context.invokeAsync(caller, request, { dryRun: true });
    if (checked.status !== 201) invalid.push({ row, message: readMessage(checked) });
  }
  if (invalid.length > 0) return rejected(invalid);

  let imported = 0;
  for (const { row, body } of records) {
    const written = await context.invokeAsync(caller, { operationId: CREATE_OPERATION, body });
    if (written.status !== 201) {
      // Inserts are separate operations, so a later failure leaves earlier rows stored.
      return {
        status: 500,
        body: {
          error: { code: 'import_incomplete', imported_count: imported, failed_row: row },
          data: { file, imported, failed: { row, message: readMessage(written) } },
        },
      };
    }
    imported += 1;
  }
  return { status: 201, body: { data: { file, imported } } };
}

/*** Parse UTF-8 text; a byte order mark is not part of the first header. */
function readCsv(bytes: Uint8Array) {
  try {
    return parseCsv(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return { ok: false as const, error: { message: 'The CSV file is not valid UTF-8.' } };
  }
}

/*** Record the preserved source file and row beside any provenance the file itself states. */
function withImportSource(
  record: UwmRecord,
  fields: readonly DbFieldDefinition[],
  source: UwmRecord,
): UwmRecord {
  if (!fields.some(({ name }) => name === 'provenance')) return record;
  const { provenance } = record;
  return {
    ...record,
    provenance: {
      ...(typeof provenance === 'object' && provenance !== null ? provenance : {}),
      import: source,
    },
  };
}

/*** Keep the API's own validation message, otherwise its error code. */
function readMessage(response: ApiResponse): string {
  const error = (response.body as undefined | { error?: { code?: string; message?: string } })
    ?.error;
  return error?.message ?? error?.code ?? 'The row was rejected.';
}

/*** Report rejected rows without writing any of the file. */
function rejected(errors: readonly UwmLabImportError[]) {
  return {
    status: 400,
    body: {
      error: { code: 'import_rejected', rows: errors, rejected_rows: errors.map(({ row }) => row) },
    },
  };
}
