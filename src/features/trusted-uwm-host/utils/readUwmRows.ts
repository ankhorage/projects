import type { ApiResponse } from '@ankhorage/api';
import { isRecord } from '@ankhorage/utility/object';

import type { UwmRecord } from '../../../types/uwm.js';

/*** Read database rows, dropping stored nulls and writing timestamps as ISO strings. */
export function readUwmRows(response: ApiResponse): readonly UwmRecord[] {
  const data = isRecord(response.body) ? response.body.data : undefined;
  const rows: readonly unknown[] = Array.isArray(data) ? data : data === undefined ? [] : [data];
  return rows.filter(isRecord).map((row) =>
    Object.fromEntries(
      Object.entries(row)
        .filter(([, value]) => value !== null && value !== undefined)
        .map(([name, value]) => [name, value instanceof Date ? value.toISOString() : value]),
    ),
  );
}
