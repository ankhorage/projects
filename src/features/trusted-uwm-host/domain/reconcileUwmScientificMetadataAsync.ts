import { UWM_SCIENTIFIC_EXCHANGE_PROFILE } from '@ankhorage/templates';
import { isRecord } from '@ankhorage/utility/object';

import type { UwmCaller, UwmRecord } from '../../../types/uwm.js';
import type { UwmHostContext } from '../../../types/uwmHost.js';
import { readUwmRows } from '../utils/readUwmRows.js';
import { uwmResponse } from '../utils/uwmResponse.js';

const MAXIMUM_RECORDS = 200;
type Entry = Readonly<{
  identity: Readonly<Record<string, string>>;
  record: UwmRecord;
  relationships: Readonly<
    Record<string, Readonly<{ identity: Readonly<Record<string, string>>; resource: string }>>
  >;
  resource: string;
}>;

/*** Reconcile the bounded profile envelope through only visible declared entity operations. */
export async function reconcileUwmScientificMetadataAsync(
  context: UwmHostContext,
  caller: UwmCaller,
  value: unknown,
) {
  const records = readImport(value);
  if (!records) return uwmResponse(400, 'invalid_metadata_import');
  const known = new Map<string, string>();
  const outcomes: unknown[] = [];
  for (const [rowIndex, entry] of records.entries()) {
    const outcome = await reconcileRecordAsync(context, caller, entry, known);
    outcomes.push({
      ...outcome,
      rowIndex,
      ...('reason' in outcome ? { code: outcome.reason } : {}),
    });
    if (outcome.status === 'created' || outcome.status === 'reconciled') continue;
    const unattempted = records.slice(rowIndex + 1).map(({ resource }, offset) => ({
      resource,
      rowIndex: rowIndex + offset + 1,
      status: 'unattempted',
    }));
    outcomes.push(...unattempted);
    return {
      status: outcome.status === 'conflict' ? 409 : outcome.status === 'unresolved' ? 422 : 500,
      body: { error: { code: 'metadata_import_incomplete' }, data: { outcomes } },
    };
  }
  return { status: 201, body: { data: { profile: profileReference(), outcomes } } };
}

/*** Resolve relationships, reuse an equal record, or create exactly one visible record. */
async function reconcileRecordAsync(
  context: UwmHostContext,
  caller: UwmCaller,
  entry: Entry,
  known: Map<string, string>,
) {
  const list = `${entry.resource}.list`;
  const create = `${entry.resource}.create`;
  if (!canReconcile(context, caller, list, create))
    return outcome(entry, 'unresolved', 'operation_unavailable');
  if (!hasMatchingIdentity(entry)) return outcome(entry, 'conflict', 'identity_body_mismatch');
  const body = await resolveRelationshipsAsync(context, caller, entry, known);
  if (!body) return outcome(entry, 'unresolved', 'relationship_not_found');
  return reconcileResolvedRecordAsync(context, caller, entry, known, list, create, body);
}

/*** Require both declared operations and grants before reading or writing metadata. */
function canReconcile(context: UwmHostContext, caller: UwmCaller, list: string, create: string) {
  return (
    context.hasOperation(list) &&
    context.hasOperation(create) &&
    context.isGranted(caller, list) &&
    context.isGranted(caller, create)
  );
}

/*** Require each portable identity field to agree with the submitted record. */
function hasMatchingIdentity(entry: Entry) {
  return Object.entries(entry.identity).every(
    ([field, value]) => valueOf(entry.record, field) === value,
  );
}

/*** Reconcile a record after its identity and relationship body have been resolved. */
async function reconcileResolvedRecordAsync(
  context: UwmHostContext,
  caller: UwmCaller,
  entry: Entry,
  known: Map<string, string>,
  list: string,
  create: string,
  body: UwmRecord,
) {
  const response = await context.invokeAsync(caller, {
    operationId: list,
    query: Object.fromEntries(
      Object.entries(entry.identity).map(([field, item]) => [`filter[${field}]`, item]),
    ),
  });
  if (response.status !== 200) return outcome(entry, 'unresolved', 'not_visible');
  const matches = readUwmRows(response).filter((record) => matchesIdentity(record, entry.identity));
  if (matches.length > 1) return outcome(entry, 'conflict', 'ambiguous_identity');
  const [existing] = matches;
  if (existing) {
    const id = typeof existing.id === 'string' ? existing.id : undefined;
    if (id) known.set(key(entry.resource, entry.identity), id);
    return Object.entries(body).every(
      ([field, item]) => JSON.stringify(valueOf(existing, field)) === JSON.stringify(item),
    )
      ? { resource: entry.resource, status: 'reconciled' as const, id }
      : outcome(entry, 'conflict', 'identity_conflict', id);
  }
  const created = await context.invokeAsync(caller, { operationId: create, body });
  const id = created.status === 201 ? createdId(created.body) : undefined;
  if (!id)
    return outcome(
      entry,
      created.status === 201 ? 'unknown' : 'incomplete',
      created.status === 201 ? 'write_unconfirmed' : 'write_rejected',
    );
  known.set(key(entry.resource, entry.identity), id);
  return { resource: entry.resource, status: 'created' as const, id };
}

/*** Resolve each relationship through an earlier created record or a caller-visible list. */
async function resolveRelationshipsAsync(
  context: UwmHostContext,
  caller: UwmCaller,
  entry: Entry,
  known: ReadonlyMap<string, string>,
): Promise<undefined | UwmRecord> {
  const pairs = await Promise.all(
    Object.entries(entry.relationships).map(async ([field, target]) => {
      const knownId = known.get(key(target.resource, target.identity));
      if (knownId) return [field, knownId] as const;
      const operationId = `${target.resource}.list`;
      if (!context.hasOperation(operationId) || !context.isGranted(caller, operationId))
        return undefined;
      const response = await context.invokeAsync(caller, { operationId });
      const matches =
        response.status === 200
          ? readUwmRows(response).filter((record) => matchesIdentity(record, target.identity))
          : [];
      const [match] = matches;
      return matches.length === 1 && match && typeof match.id === 'string'
        ? ([field, match.id] as const)
        : undefined;
    }),
  );
  return pairs.every((pair): pair is readonly [string, string] => pair !== undefined)
    ? { ...entry.record, ...Object.fromEntries(pairs) }
    : undefined;
}

/*** Parse only the exact published profile and bounded explicitly identified records. */
function readImport(value: unknown): readonly Entry[] | undefined {
  if (
    !isRecord(value) ||
    !matchesProfile(value.profile) ||
    !Array.isArray(value.records) ||
    value.records.length > MAXIMUM_RECORDS
  )
    return undefined;
  const records = value.records.map(readEntry);
  return records.every((record): record is Entry => record !== undefined) ? records : undefined;
}
/*** Reject anonymous records before a declared operation executes. */
function readEntry(value: unknown): Entry | undefined {
  if (!isRecord(value) || !isRecord(value.record) || typeof value.resource !== 'string')
    return undefined;
  const identity = readIdentity(value.identity);
  const relationships = readRelationships(value.relationships);
  return identity && relationships
    ? { identity, record: value.record, relationships, resource: value.resource }
    : undefined;
}
/*** Read a non-empty provider identity. */
function readIdentity(value: unknown): Readonly<Record<string, string>> | undefined {
  if (!isRecord(value) || !isRecord(value.fields)) return undefined;
  const fields = Object.entries(value.fields).filter(
    (entry): entry is [string, string] =>
      typeof entry[1] === 'string' && entry[1].trim().length > 0,
  );
  return fields.length > 0 && fields.length === Object.keys(value.fields).length
    ? Object.fromEntries(fields)
    : undefined;
}
/*** Read relationship identities without accepting foreign internal IDs. */
function readRelationships(value: unknown) {
  if (value === undefined) return {};
  if (!isRecord(value)) return undefined;
  const entries = Object.entries(value).map(([field, target]) =>
    isRecord(target) && typeof target.resource === 'string'
      ? (() => {
          const identity = readIdentity(target.identity);
          return identity ? ([field, { identity, resource: target.resource }] as const) : undefined;
        })()
      : undefined,
  );
  return entries.every(
    (entry): entry is readonly [string, Entry['relationships'][string]] => entry !== undefined,
  )
    ? Object.fromEntries(entries)
    : undefined;
}
/*** Compare the submitted stable identity exactly. */
function matchesIdentity(record: UwmRecord, identity: Readonly<Record<string, string>>) {
  return Object.entries(identity).every(([field, value]) => valueOf(record, field) === value);
}
/*** Preserve an explicit incomplete outcome. */
function outcome(
  entry: Entry,
  status: 'conflict' | 'incomplete' | 'unknown' | 'unresolved',
  reason: string,
  id?: string,
) {
  return { resource: entry.resource, status, reason, ...(id ? { id } : {}) };
}
/*** Build a deterministic identity key for one reconciliation pass. */
function key(resource: string, identity: Readonly<Record<string, string>>) {
  return `${resource}:${JSON.stringify(Object.entries(identity).sort(([left], [right]) => left.localeCompare(right)))}`;
}
/*** Read only a server-confirmed generated ID. */
function createdId(value: unknown) {
  if (!isRecord(value)) return undefined;
  if (isRecord(value.data) && typeof value.data.id === 'string') return value.data.id;
  const { data } = value;
  if (!Array.isArray(data)) return undefined;
  const created: unknown = data.at(0);
  return isRecord(created) && typeof created.id === 'string' ? created.id : undefined;
}
/*** Require the exact published profile version. */
function matchesProfile(value: unknown) {
  return (
    isRecord(value) &&
    value.profile === UWM_SCIENTIFIC_EXCHANGE_PROFILE.id &&
    value.version === UWM_SCIENTIFIC_EXCHANGE_PROFILE.version
  );
}
/*** State profile provenance without external-standard claims. */
function profileReference() {
  return {
    id: UWM_SCIENTIFIC_EXCHANGE_PROFILE.id,
    version: UWM_SCIENTIFIC_EXCHANGE_PROFILE.version,
    published_draft: UWM_SCIENTIFIC_EXCHANGE_PROFILE.publishedDraft,
  };
}

/*** Read one own record value without permitting inherited properties. */
function valueOf(record: UwmRecord, field: string): unknown {
  return Object.entries(record).find(([name]) => name === field)?.[1];
}
