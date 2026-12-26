import type { DbFieldDefinition } from '@ankhorage/contracts/db';
import type { TabularData } from '@ankhorage/utility/tabular';

import type { UwmLabImportError, UwmRecord } from '../../../types/uwm.js';
import { UWM_ACTOR_FIELDS, UWM_MAXIMUM_IMPORT_ROWS } from '../constants/uwmHost.js';

type LabRow = Readonly<{ record: UwmRecord; row: number }>;

/***
 * Turn a header row of declared field names into records. Missing cells stay absent, a zero stays a
 * zero and text such as qualifiers is kept as reported; nothing is guessed.
 */
export function readUwmLabRows(
  data: TabularData,
  fields: readonly DbFieldDefinition[],
): Readonly<{ errors: readonly UwmLabImportError[]; rows: readonly LabRow[] }> {
  const [header = [], ...body] = data.rows;
  const columns = header.map((name) =>
    fields.find(
      (field) =>
        field.name === name &&
        field.generatedOnInsert === undefined &&
        !UWM_ACTOR_FIELDS.includes(field.name),
    ),
  );
  const headerErrors = header.flatMap((name, index) =>
    columns.at(index) === undefined || header.indexOf(name) !== index
      ? [{ row: 1, message: `Column ${index + 1} is not an importable field or is repeated.` }]
      : [],
  );
  if (header.length === 0 || headerErrors.length > 0) {
    return {
      rows: [],
      errors:
        header.length === 0 ? [{ message: 'A header row is required.', row: 1 }] : headerErrors,
    };
  }
  const filled = body
    .map((cells, index) => ({ cells, row: index + 2 }))
    .filter(({ cells }) => cells.some((cell) => cell !== null && cell !== ''));
  if (filled.length === 0 || filled.length > UWM_MAXIMUM_IMPORT_ROWS) {
    const message = `The file must hold between 1 and ${UWM_MAXIMUM_IMPORT_ROWS} data rows.`;
    return { rows: [], errors: [{ row: 2, message }] };
  }
  const parsed = filled.map(({ cells, row }) => readRow(cells, row, columns));
  return {
    rows: parsed.flatMap((result) => ('record' in result ? [result] : [])),
    errors: parsed.flatMap((result) => ('message' in result ? [result] : [])),
  };
}

/*** Convert the cells of one row according to the declared field types. */
function readRow(
  cells: TabularData['rows'][number],
  row: number,
  columns: readonly (DbFieldDefinition | undefined)[],
): LabRow | UwmLabImportError {
  if (cells.slice(columns.length).some((cell) => cell !== null && cell !== '')) {
    return { row, message: 'The row has more cells than the header.' };
  }
  const entries: [string, unknown][] = [];
  for (const [index, field] of columns.entries()) {
    const cell = cells.at(index);
    if (!field || cell === undefined || cell === null || cell === '') continue;
    const value = readCell(field, cell);
    if (value === undefined) {
      return { row, message: `Field ${field.name} must be a valid ${field.type}.` };
    }
    entries.push([field.name, value]);
  }
  return { row, record: Object.fromEntries(entries) };
}

/*** Read one present cell; only numbers, booleans and JSON objects change representation. */
function readCell(field: DbFieldDefinition, cell: string): unknown {
  if (field.type === 'number') {
    const value = /^-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/u.test(cell) ? Number(cell) : NaN;
    return Number.isFinite(value) ? value : undefined;
  }
  if (field.type === 'boolean') {
    return cell === 'true' ? true : cell === 'false' ? false : undefined;
  }
  if (field.type !== 'json') return cell;
  try {
    const value: unknown = JSON.parse(cell);
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : undefined;
  } catch {
    return undefined;
  }
}
