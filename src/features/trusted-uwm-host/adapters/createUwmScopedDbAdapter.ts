import type { DbAdapter, DbFilter, DbRecord, DbTableInput } from '@ankhorage/contracts/db';

import type { UwmRecord } from '../../../types/uwm.js';

type Visibility = (
  collection: string,
  record: UwmRecord,
  access: 'read' | 'write',
) => Promise<boolean>;

/***
 * Restrict one caller to visible rows. Hidden rows read as absent and cannot be changed or removed;
 * paging applies after visibility so hidden rows never count. A dry run validates inserts only.
 */
export function createUwmScopedDbAdapter(
  inner: DbAdapter,
  isVisibleAsync: Visibility,
  dryRun = false,
): DbAdapter {
  return {
    // Matching rows are established before every change, so affected rows are always known.
    capabilities: { ...inner.capabilities, returning: true, transactions: false },
    select: selectVisible(inner, isVisibleAsync),
    findById: findVisibleById(inner, isVisibleAsync),
    insert: async <TRecord extends object = DbRecord>(input: Parameters<DbAdapter['insert']>[0]) =>
      dryRun
        ? { ok: true as const, data: [] }
        : inner.insert<TRecord>(input as Parameters<typeof inner.insert<TRecord>>[0]),
    update: updateVisible(inner, isVisibleAsync),
    delete: deleteVisible(inner, isVisibleAsync),
  };
}

/*** Select without paging, filter by visibility and page the visible rows. */
function selectVisible(inner: DbAdapter, isVisibleAsync: Visibility): DbAdapter['select'] {
  return async <TRecord extends object = DbRecord>(input: Parameters<DbAdapter['select']>[0]) => {
    const { page, columns: _columns, ...query } = input;
    const result = await inner.select<TRecord>(query);
    if (!result.ok) return result;
    const visible = await filterVisibleAsync(isVisibleAsync, input.table, result.data, 'read');
    const offset = page?.offset ?? 0;
    const end = page?.limit === undefined ? undefined : offset + page.limit;
    return { ok: true as const, data: visible.slice(offset, end) };
  };
}

/*** Read one record and hide it unless the caller may see it. */
function findVisibleById(inner: DbAdapter, isVisibleAsync: Visibility): DbAdapter['findById'] {
  return async <TRecord extends object = DbRecord>(input: Parameters<DbAdapter['findById']>[0]) => {
    const { columns: _columns, ...query } = input;
    const result = await inner.findById<TRecord>(query);
    if (!result.ok) return result;
    const record = 'data' in result ? result.data : null;
    const visible =
      record !== null && (await isVisibleAsync(input.table, record as UwmRecord, 'read'));
    return { ok: true as const, data: visible ? record : null };
  };
}

/*** Update only when every targeted row stays writable for the caller. */
function updateVisible(inner: DbAdapter, isVisibleAsync: Visibility): DbAdapter['update'] {
  return async <TRecord extends object = DbRecord>(input: Parameters<DbAdapter['update']>[0]) => {
    const current = await writableRowsAsync<TRecord>(inner, isVisibleAsync, input, input.values);
    if (!current.ok || current.data.length === 0) return current;
    const result = await inner.update<TRecord>(input);
    if (!result.ok || inner.capabilities.returning) return result;
    const changed = current.data.map((row) => ({ ...row, ...input.values }));
    return { ok: true as const, data: changed };
  };
}

/*** Remove only rows the caller may write. */
function deleteVisible(inner: DbAdapter, isVisibleAsync: Visibility): DbAdapter['delete'] {
  return async <TRecord extends object = DbRecord>(input: Parameters<DbAdapter['delete']>[0]) => {
    const current = await writableRowsAsync<TRecord>(inner, isVisibleAsync, input, {});
    if (!current.ok || current.data.length === 0) return current;
    const result = await inner.delete<TRecord>(input);
    return !result.ok || inner.capabilities.returning ? result : current;
  };
}

/*** Keep only the rows the caller may access. */
async function filterVisibleAsync<TRecord extends object>(
  isVisibleAsync: Visibility,
  collection: string,
  rows: readonly TRecord[],
  access: 'read' | 'write',
): Promise<TRecord[]> {
  const decisions = await Promise.all(
    rows.map(async (row) => ({
      row,
      visible: await isVisibleAsync(collection, row as UwmRecord, access),
    })),
  );
  return decisions.flatMap(({ row, visible }) => (visible ? [row] : []));
}

/*** Return the targeted rows only when the caller may write every one before and after the change. */
async function writableRowsAsync<TRecord extends object>(
  inner: DbAdapter,
  isVisibleAsync: Visibility,
  target: DbTableInput & Readonly<{ filters: readonly DbFilter[] }>,
  changes: object,
) {
  const result = await inner.select<TRecord>({
    table: target.table,
    ...(target.schema === undefined ? {} : { schema: target.schema }),
    filters: target.filters,
  });
  if (!result.ok) return result;
  const after = result.data.map((row) => ({ ...row, ...changes }));
  const before = await filterVisibleAsync(isVisibleAsync, target.table, result.data, 'write');
  const next = await filterVisibleAsync(isVisibleAsync, target.table, after, 'write');
  const allowed = before.length === result.data.length && next.length === after.length;
  return { ok: true as const, data: allowed ? result.data : [] };
}
