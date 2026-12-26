import type { DbFieldDefinition } from '@ankhorage/contracts/db';
import type { TabularCell, TabularData } from '@ankhorage/utility/tabular';

import type { UwmRecord, UwmScienceExportRequest } from '../../../types/uwm.js';

/***
 * Lay visible records out by declared field. The raw representation omits the normalized numeric
 * value wherever the collection keeps the reported text beside it. Absent stays an empty cell.
 */
export function createUwmScienceTable(
  records: readonly UwmRecord[],
  fields: readonly DbFieldDefinition[],
  representation: UwmScienceExportRequest['representation'],
): TabularData {
  const keepsRawText = fields.some(({ name }) => name === 'raw_value');
  const names = fields
    .map(({ name }) => name)
    .filter((name) => representation === 'normalized' || !keepsRawText || name !== 'value');
  return {
    rows: [
      names,
      ...records.map((record) => {
        const values = new Map(Object.entries(record));
        return names.map((name) => toCell(values.get(name)));
      }),
    ],
  };
}

/*** Write one stored value as text without inventing a value for a missing one. */
function toCell(value: unknown): TabularCell {
  if (value === undefined || value === null) return null;
  return typeof value === 'string' ? value : JSON.stringify(value);
}
