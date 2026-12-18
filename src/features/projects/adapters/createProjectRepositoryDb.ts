import type { DbAdapter, DbResult } from '@ankhorage/contracts/db';
import { isRecord } from '@ankhorage/utility/object';

import type { Project } from '../../../types/projects.js';
import { isProject } from '../domain/isProject.js';
import type { ProjectRepository } from '../ports/ProjectRepository.js';

type DbProjectRepositoryOptions = Readonly<{
  /** Provider-neutral record persistence selected by the trusted host. */
  db: DbAdapter;
  /** Server-verified tenant; every record key and query is scoped to it. */
  tenantId: string;
  /** Table that holds one record per tenant project. Defaults to `projects`. */
  table?: string;
}>;

/** One stored record: the canonical project plus the envelope used for isolation and concurrency. */
type ProjectRecord = Readonly<{
  id: string;
  incarnation: string;
  project: Project;
  tenantId: string;
  version: number;
}>;

const DEFAULT_TABLE = 'projects';
const PAGE_SIZE = 200;
const MAX_UPDATE_ATTEMPTS = 3;

/*** Create the project repository port over any published `DbAdapter`, scoped to one tenant.
 *
 * The canonical `Project` document is stored unchanged in `project`. Mutations are guarded by a
 * version and incarnation filters so a concurrent writer is detected by the provider's atomic
 * filtered update. Retries stay within the original record incarnation and never mutate a
 * delete/recreate successor.
 */
export function createProjectRepositoryDb(options: DbProjectRepositoryOptions): ProjectRepository {
  const { tenantId } = options;
  if (tenantId.trim() === '' || tenantId.includes(':')) {
    throw new Error('Project persistence requires a valid tenant identity.');
  }
  const context: Context = { db: options.db, tenantId, table: options.table ?? DEFAULT_TABLE };

  return {
    listAsync: async (): Promise<readonly Project[]> =>
      [...(await listPageAsync(context, 0))].sort((left, right) => left.id.localeCompare(right.id)),
    readAsync: async (id: string): Promise<null | Project> =>
      (await readRecordAsync(context, id))?.project ?? null,
    createAsync: async (project: Project): Promise<void> => createRecordAsync(context, project),
    updateAsync: async (id, update) => updateRecordAsync(context, id, update, 0, null),
    deleteAsync: async (id: string): Promise<null | Project> => deleteRecordAsync(context, id),
  };
}

type Context = Readonly<{ db: DbAdapter; table: string; tenantId: string }>;

/*** Build the tenant-qualified primary key of one project record. */
function recordId(context: Context, id: string): string {
  return `${context.tenantId}:${assertProjectId(id)}`;
}

/*** Read and validate one project record, or null when the tenant has no such project. */
async function readRecordAsync(context: Context, id: string): Promise<null | ProjectRecord> {
  const found = unwrap(
    await context.db.findById<Record<string, unknown>>({
      table: context.table,
      id: recordId(context, id),
    }),
  );
  return found === null ? null : parseRecord(found, context.tenantId, id);
}

/*** Read every project of the tenant, one stable page after another. */
async function listPageAsync(context: Context, offset: number): Promise<readonly Project[]> {
  const rows = unwrap(
    await context.db.select<Record<string, unknown>>({
      table: context.table,
      filters: [{ field: 'tenantId', operator: 'eq', value: context.tenantId }],
      sort: [{ direction: 'asc', field: 'id' }],
      page: { limit: PAGE_SIZE, offset },
    }),
  );
  const page = rows.map((row) => parseRecord(row, context.tenantId, null).project);
  return rows.length < PAGE_SIZE
    ? page
    : [...page, ...(await listPageAsync(context, offset + PAGE_SIZE))];
}

/*** Insert a new version-1 record; an existing identity is reported as a duplicate. */
async function createRecordAsync(context: Context, project: Project): Promise<void> {
  assertValidProject(project);
  const record: ProjectRecord = {
    id: recordId(context, project.id),
    incarnation: crypto.randomUUID(),
    tenantId: context.tenantId,
    version: 1,
    project,
  };
  const inserted = await context.db.insert<ProjectRecord>({
    table: context.table,
    values: record,
  });
  if (inserted.ok) return;
  // Providers report duplicate keys with provider-specific codes, so confirm by reading.
  if ((await readRecordAsync(context, project.id)) !== null) {
    throw new Error(`Project identity '${project.id}' already exists.`);
  }
  unwrap(inserted);
}

/*** Apply an update only if the record is unchanged since it was read, retrying on a lost race. */
async function updateRecordAsync(
  context: Context,
  id: string,
  update: (project: Project) => null | Project,
  attempt: number,
  expectedIncarnation: null | string,
): Promise<null | Project> {
  const current = await readRecordAsync(context, id);
  if (current === null) return null;
  if (expectedIncarnation !== null && current.incarnation !== expectedIncarnation) {
    throw new Error(`Project identity '${id}' was recreated during update.`);
  }
  const updated = update(current.project);
  if (updated === null) return null;
  if (updated.id !== id) throw new Error('Project update cannot change identity.');
  assertValidProject(updated);
  const written = unwrap(
    await context.db.update<Record<string, unknown>>({
      table: context.table,
      filters: guardFor(
        recordId(context, id),
        context.tenantId,
        current.version,
        current.incarnation,
      ),
      values: { version: current.version + 1, project: updated },
    }),
  );
  if (written.length > 0) return updated;
  if (attempt + 1 >= MAX_UPDATE_ATTEMPTS) throw new Error(`Project identity '${id}' is busy.`);
  return updateRecordAsync(context, id, update, attempt + 1, current.incarnation);
}

/*** Delete a record only while it is still at the version that was read. */
async function deleteRecordAsync(context: Context, id: string): Promise<null | Project> {
  const current = await readRecordAsync(context, id);
  if (current === null) return null;
  const removed = unwrap(
    await context.db.delete({
      table: context.table,
      filters: guardFor(
        recordId(context, id),
        context.tenantId,
        current.version,
        current.incarnation,
      ),
    }),
  );
  if (removed.length === 0) throw new Error(`Project identity '${id}' is busy.`);
  return current.project;
}

/*** Filters that match one record only while it is still at the version that was read. */
function guardFor(id: string, tenantId: string, version: number, incarnation: string) {
  return [
    { field: 'id', operator: 'eq', value: id },
    { field: 'tenantId', operator: 'eq', value: tenantId },
    { field: 'version', operator: 'eq', value: version },
    { field: 'incarnation', operator: 'eq', value: incarnation },
  ] as const;
}

/*** Accept only canonical project identities, which cannot collide with the tenant delimiter. */
function assertProjectId(id: string): string {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) throw new Error('Project identity is invalid.');
  return id;
}

/*** Refuse to persist anything that is not the canonical portable project representation. */
function assertValidProject(project: Project): void {
  if (!isProject(project)) throw new Error('Project document is invalid.');
  assertProjectId(project.id);
}

/*** Validate a stored record, its tenant scope and its key before it enters the application. */
function parseRecord(
  value: Record<string, unknown>,
  tenantId: string,
  expectedProjectId: null | string,
): ProjectRecord {
  const { id, incarnation, project, version } = value;
  if (
    !isRecord(value) ||
    value.tenantId !== tenantId ||
    typeof incarnation !== 'string' ||
    incarnation.length === 0 ||
    typeof version !== 'number' ||
    !isProject(project) ||
    id !== `${tenantId}:${project.id}` ||
    (expectedProjectId !== null && project.id !== expectedProjectId)
  ) {
    throw new Error('Project persistence record is invalid.');
  }
  return { id, incarnation, tenantId, version, project };
}

/*** Return provider data or raise the provider's failure with its code and original cause. */
function unwrap<TData>(result: DbResult<TData>): TData {
  if (result.ok) return (result as { data: TData }).data;
  throw new Error(`Project persistence failed (${result.error.code}): ${result.error.message}`, {
    cause: result.error.cause ?? result.error,
  });
}
