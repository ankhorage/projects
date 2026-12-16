import type { DbAdapter, DbFilter, DbRecord, DbResult } from '@ankhorage/contracts/db';

/*** Create an in-memory `DbAdapter` that honors the contract's atomic filtered writes and unique ids. */
export function createMemoryDbAdapter(): DbAdapter {
  const tables = new Map<string, DbRecord[]>();
  const rows = (table: string): DbRecord[] => tables.get(table) ?? [];
  const matches = (record: DbRecord, filters: readonly DbFilter[] = []): boolean =>
    filters.every((filter) => filter.operator === 'eq' && record[filter.field] === filter.value);
  const ok = <T>(data: T): DbResult<T> => ({ ok: true, data }) as DbResult<T>;

  return {
    capabilities: { realtime: false, returning: true, transactions: false },
    insert: async <T extends object>(input: { table: string; values: readonly T[] | T }) => {
      const values = (Array.isArray(input.values) ? input.values : [input.values]) as DbRecord[];
      if (values.some((value) => rows(input.table).some((row) => row.id === value.id))) {
        return { ok: false, error: { code: 'db-fs/conflict', message: 'duplicate id' } };
      }
      tables.set(input.table, [...rows(input.table), ...structuredClone(values)]);
      return ok(values as T[]);
    },
    select: async <T extends object>(input: {
      table: string;
      filters?: readonly DbFilter[];
      page?: { limit?: number; offset?: number };
    }) => {
      const found = rows(input.table).filter((row) => matches(row, input.filters));
      const offset = input.page?.offset ?? 0;
      const page = found.slice(offset, offset + (input.page?.limit ?? found.length));
      return ok(structuredClone(page) as T[]);
    },
    findById: async <T extends object>(input: { table: string; id: number | string }) =>
      ok(
        (structuredClone(rows(input.table).find((row) => row.id === input.id)) ?? null) as null | T,
      ),
    update: async <T extends object>(input: {
      table: string;
      filters: readonly DbFilter[];
      values: Partial<T>;
    }) => {
      const updated: DbRecord[] = [];
      tables.set(
        input.table,
        rows(input.table).map((row) => {
          if (!matches(row, input.filters)) return row;
          const next = { ...row, ...structuredClone(input.values as DbRecord) };
          updated.push(next);
          return next;
        }),
      );
      return ok(structuredClone(updated) as T[]);
    },
    delete: async <T extends object>(input: { table: string; filters: readonly DbFilter[] }) => {
      const removed = rows(input.table).filter((row) => matches(row, input.filters));
      tables.set(
        input.table,
        rows(input.table).filter((row) => !removed.includes(row)),
      );
      return ok(removed as T[]);
    },
  };
}
