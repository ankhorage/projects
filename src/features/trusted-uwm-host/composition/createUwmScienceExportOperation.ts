import { Buffer } from 'node:buffer';

import { writeCsv, writeXlsxAsync } from '@ankhorage/utility/tabular';

import type { UwmHostContext, UwmHostHandlers } from '../../../types/uwmHost.js';
import { UWM_EXPORT_RESOURCES } from '../constants/uwmHost.js';
import { UWM_HOST_OPERATIONS } from '../constants/uwmOperations.js';
import { createUwmScienceTable } from '../domain/createUwmScienceTable.js';
import { readUwmRows } from '../utils/readUwmRows.js';
import { uwmResponse } from '../utils/uwmResponse.js';

/*** Export the caller's visible records of one scientific collection. */
export function createUwmScienceExportOperation(context: UwmHostContext): UwmHostHandlers {
  return {
    [UWM_HOST_OPERATIONS.scienceExport.id]: async (request, caller) => {
      const { resource, format, representation } = request.query;
      if (
        typeof resource !== 'string' ||
        !UWM_EXPORT_RESOURCES.includes(resource) ||
        (format !== 'csv' && format !== 'xlsx') ||
        (representation !== 'raw' && representation !== 'normalized')
      ) {
        return uwmResponse(400, 'invalid_export');
      }
      const operationId = `${resource}.list`;
      const response = await context.invokeAsync(caller, { operationId });
      if (response.status !== 200) return response;
      const table = createUwmScienceTable(
        readUwmRows(response),
        context.fieldsOf(operationId),
        representation,
      );
      const body = format === 'csv' ? writeCsv(table) : Buffer.from(await writeXlsxAsync(table));
      return {
        body,
        headers: {
          'cache-control': 'private, no-store',
          'content-disposition': `attachment; filename="${resource}-${representation}.${format}"`,
          'content-type':
            format === 'csv'
              ? 'text/csv; charset=utf-8'
              : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'x-content-type-options': 'nosniff',
        },
      };
    },
  };
}
