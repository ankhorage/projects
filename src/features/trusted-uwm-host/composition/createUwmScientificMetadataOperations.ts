import { UWM_SCIENTIFIC_EXCHANGE_PROFILE } from '@ankhorage/templates';
import { isRecord } from '@ankhorage/utility/object';

import type { UwmCaller, UwmRecord } from '../../../types/uwm.js';
import type { UwmHostContext, UwmHostHandlers } from '../../../types/uwmHost.js';
import { UWM_HOST_OPERATIONS } from '../constants/uwmOperations.js';
import { uwmScientificMetadataProfileFields } from '../domain/uwmScientificMetadataProfileFields.js';
import { readUwmRows } from '../utils/readUwmRows.js';
import { uwmResponse } from '../utils/uwmResponse.js';

const MAXIMUM_METADATA_IMPORT_RECORDS = 200;

const CATEGORY_RESOURCES = {
  what: ['scientific_variable', 'variable_identifier'],
  where: ['location', 'site_identifier', 'site_context', 'source_dataset_site'],
  how: [
    'scientific_method',
    'laboratory',
    'sensor_device',
    'sensor_deployment',
    'sensor_service',
    'sensor_quality_period',
  ],
  log: ['environmental_observation', 'lab_result', 'bioassay_result', 'model_estimate'],
  find_it: [
    'source_dataset',
    'dataset_version',
    'scientific_contact',
    'source_dataset_contact',
    'published_dataset',
    'qa_review',
  ],
} as const;

type MetadataImportRecord = Readonly<{
  identity: Readonly<Record<string, string>>;
  record: UwmRecord;
  relationships: Readonly<
    Record<string, Readonly<{ identity: Readonly<Record<string, string>>; resource: string }>>
  >;
  resource: string;
}>;

/***
 * Exchange the published UWM profile without creating another scientific model. Records always
 * remain the declared entity records; this operation adds only the profile identity, categories,
 * completeness observations, and explicit reconciliation outcomes around them.
 */
export function createUwmScientificMetadataOperations(context: UwmHostContext): UwmHostHandlers {
  return {
    [UWM_HOST_OPERATIONS.metadataExchange.id]: async (request, caller) => {
      if (!matchesProfile(request.query)) return uwmResponse(400, 'invalid_profile');
      const categories = await readCategoriesAsync(context, caller);
      return {
        status: 200,
        body: {
          data: {
            profile: profileReference(),
            categories,
            validation: validateCompleteness(categories),
          },
        },
      };
    },
    [UWM_HOST_OPERATIONS.metadataImport.id]: async (request, caller) => {
      const input = readImport(request.body);
      if (!input) return uwmResponse(400, 'invalid_metadata_import');
      return reconcileAsync(context, caller, input);
    },
  };
}

/*** Read only entity lists declared by this host and authorized for this caller. */
async function readCategoriesAsync(context: UwmHostContext, caller: UwmCaller) {
  const categories = await Promise.all(
    Object.entries(CATEGORY_RESOURCES).map(async ([category, resources]) => {
      const entries = await Promise.all(
        resources.map(async (resource) => ({
          resource,
          ...(await readResourceAsync(context, caller, resource)),
        })),
      );
      return [category, entries] as const;
    }),
  );
  return Object.fromEntries(categories);
}

/*** Preserve an unavailable declared operation as incomplete evidence, rather than inventing data. */
async function readResourceAsync(context: UwmHostContext, caller: UwmCaller, resource: string) {
  const operationId = `${resource}.list`;
  if (!context.hasOperation(operationId) || !context.isGranted(caller, operationId)) {
    return { status: 'unavailable' as const };
  }
  const response = await context.invokeAsync(caller, { operationId });
  return response.status === 200
    ? { records: readUwmRows(response), status: 'available' as const }
    : { status: 'unavailable' as const };
}

/*** State the published profile identity including the draft provenance without claiming a standard. */
function profileReference() {
  return {
    id: UWM_SCIENTIFIC_EXCHANGE_PROFILE.id,
    version: UWM_SCIENTIFIC_EXCHANGE_PROFILE.version,
    published_draft: UWM_SCIENTIFIC_EXCHANGE_PROFILE.publishedDraft,
  };
}

/*** Report required profile fields as complete, missing, unknown, or not applicable from visible records. */
function validateCompleteness(categories: Record<string, readonly unknown[]>) {
  const records = Object.values(categories).flatMap((entries) =>
    entries.flatMap((entry) =>
      isRecord(entry) && Array.isArray(entry.records) ? entry.records.filter(isRecord) : [],
    ),
  );
  return {
    outcome: records.length === 0 ? 'incomplete' : 'observed',
    fields: UWM_SCIENTIFIC_EXCHANGE_PROFILE.fields.map((field) => ({
      ...field,
      status: completenessOf(field.id, records),
    })),
  };
}

/*** Map each published field requirement to the existing entity fields, preserving absent states. */
function completenessOf(id: string, records: readonly UwmRecord[]) {
  const fields = uwmScientificMetadataProfileFields(id);
  const values = fields.flatMap((field) =>
    records.map((record) => new Map(Object.entries(record)).get(field)),
  );
  if (values.some((value) => value !== undefined && value !== null && value !== ''))
    return 'complete';
  if (records.some((record) => record.value_state === 'unknown')) return 'unknown';
  if (records.some((record) => record.value_state === 'not_measured')) return 'not_applicable';
  return 'missing';
}

/*** Accept only the published profile identity and a bounded list of explicitly identified records. */
function readImport(value: unknown): readonly MetadataImportRecord[] | undefined {
  if (!isRecord(value) || !matchesProfile(value.profile) || !Array.isArray(value.records))
    return undefined;
  if (value.records.length > MAXIMUM_METADATA_IMPORT_RECORDS) return undefined;
  const records = value.records.map(readImportRecord);
  return records.every((record): record is MetadataImportRecord => record !== undefined)
    ? records
    : undefined;
}

/*** Reject anonymous or malformed reconciliation records before any declared entity operation executes. */
function readImportRecord(value: unknown): MetadataImportRecord | undefined {
  if (!isRecord(value) || !isRecord(value.record) || typeof value.resource !== 'string')
    return undefined;
  const identity = readIdentity(value.identity);
  const relationships = readRelationships(value.relationships);
  return identity && relationships
    ? { identity, record: value.record, relationships, resource: value.resource }
    : undefined;
}

/*** An identity is explicit, non-empty, and stable enough to avoid silent duplicate creation. */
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

/*** Resolve relationships by visible provider identities, never foreign internal ids. */
function readRelationships(value: unknown) {
  if (value === undefined) return {};
  if (!isRecord(value)) return undefined;
  const entries = Object.entries(value).map(([field, target]) => {
    if (!isRecord(target) || typeof target.resource !== 'string') return undefined;
    const identity = readIdentity(target.identity);
    return identity ? ([field, { identity, resource: target.resource }] as const) : undefined;
  });
  return entries.every(
    (entry): entry is readonly [string, MetadataImportRecord['relationships'][string]] =>
      entry !== undefined,
  )
    ? Object.fromEntries(entries)
    : undefined;
}

/*** Reconcile each entity through declared list/create operations and surface every non-success state. */
async function reconcileAsync(
  context: UwmHostContext,
  caller: UwmCaller,
  records: readonly MetadataImportRecord[],
) {
  const outcomes: unknown[] = [];
  const known = new Map<string, string>();
  for (const entry of records) {
    const outcome = await reconcileRecordAsync(context, caller, entry, known);
    outcomes.push(outcome);
    if (outcome.status === 'created' || outcome.status === 'reconciled') continue;
    return {
      status: outcome.status === 'conflict' ? 409 : outcome.status === 'unresolved' ? 422 : 500,
      body: { error: { code: 'metadata_import_incomplete' }, data: { outcomes } },
    };
  }
  return { status: 201, body: { data: { profile: profileReference(), outcomes } } };
}

/*** Reuse an identical visible record, refuse a conflicting one, or create exactly one new record. */
async function reconcileRecordAsync(
  context: UwmHostContext,
  caller: UwmCaller,
  entry: MetadataImportRecord,
  known: Map<string, string>,
) {
  const listOperation = `${entry.resource}.list`;
  const createOperation = `${entry.resource}.create`;
  if (!canReconcile(context, caller, listOperation, createOperation)) {
    return {
      resource: entry.resource,
      status: 'unresolved' as const,
      reason: 'operation_unavailable',
    };
  }
  const listed = await context.invokeAsync(caller, { operationId: listOperation });
  if (listed.status !== 200)
    return { resource: entry.resource, status: 'unresolved' as const, reason: 'not_visible' };
  const matches = readUwmRows(listed).filter((record) => matchesIdentity(record, entry.identity));
  if (matches.length > 1)
    return { resource: entry.resource, status: 'conflict' as const, reason: 'ambiguous_identity' };
  if (matches.length === 1) {
    const [record] = matches;
    if (!record)
      return { resource: entry.resource, status: 'incomplete' as const, reason: 'read_incomplete' };
    const id = typeof record.id === 'string' ? record.id : undefined;
    if (id) known.set(identityKey(entry.resource, entry.identity), id);
    return sameSubmittedValues(record, entry.record)
      ? { resource: entry.resource, status: 'reconciled' as const, id }
      : { resource: entry.resource, status: 'conflict' as const, reason: 'identity_conflict', id };
  }
  const body = await resolveRelationshipsAsync(context, caller, entry, known);
  if (!body)
    return {
      resource: entry.resource,
      status: 'unresolved' as const,
      reason: 'relationship_not_found',
    };
  const response = await context.invokeAsync(caller, { operationId: createOperation, body });
  if (response.status !== 201)
    return { resource: entry.resource, status: 'incomplete' as const, reason: 'write_rejected' };
  const id = readCreatedId(response.body);
  if (id) known.set(identityKey(entry.resource, entry.identity), id);
  return { resource: entry.resource, status: 'created' as const, ...(id ? { id } : {}) };
}

/*** Resolve each relationship against a prior created record or a caller-visible declared list. */
async function resolveRelationshipsAsync(
  context: UwmHostContext,
  caller: UwmCaller,
  entry: MetadataImportRecord,
  known: ReadonlyMap<string, string>,
): Promise<undefined | UwmRecord> {
  const resolved = await Promise.all(
    Object.entries(entry.relationships).map(async ([field, target]) => {
      const knownId = known.get(identityKey(target.resource, target.identity));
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
      const id =
        matches.length === 1 && match && typeof match.id === 'string' ? match.id : undefined;
      return id ? ([field, id] as const) : undefined;
    }),
  );
  return resolved.every((item): item is readonly [string, string] => item !== undefined)
    ? { ...entry.record, ...Object.fromEntries(resolved) }
    : undefined;
}

/*** Require both declared entity operations and their explicit caller grants before reconciliation. */
function canReconcile(
  context: UwmHostContext,
  caller: UwmCaller,
  listOperation: string,
  createOperation: string,
) {
  return (
    context.hasOperation(listOperation) &&
    context.hasOperation(createOperation) &&
    context.isGranted(caller, listOperation) &&
    context.isGranted(caller, createOperation)
  );
}

/*** Compare only supplied record fields so server-generated and historical fields stay untouched. */
function sameSubmittedValues(record: UwmRecord, submitted: UwmRecord) {
  const stored = new Map(Object.entries(record));
  return Object.entries(submitted).every(
    ([field, value]) => JSON.stringify(stored.get(field)) === JSON.stringify(value),
  );
}

/*** Match exactly the submitted stable identity, not a guessed provider or mutable display label. */
function matchesIdentity(record: UwmRecord, identity: Readonly<Record<string, string>>) {
  const fields = new Map(Object.entries(record));
  return Object.entries(identity).every(([field, value]) => fields.get(field) === value);
}

/*** Make a stable in-process key for a resolved entity identity. */
function identityKey(resource: string, identity: Readonly<Record<string, string>>) {
  return `${resource}:${JSON.stringify(Object.entries(identity).sort(([a], [b]) => a.localeCompare(b)))}`;
}

/*** Read the canonical runtime's server-generated id when it returns one. */
function readCreatedId(value: unknown) {
  return isRecord(value) && isRecord(value.data) && typeof value.data.id === 'string'
    ? value.data.id
    : undefined;
}

/*** Require the exact published profile and version for reads and writes. */
function matchesProfile(value: unknown) {
  return (
    isRecord(value) &&
    value.profile === UWM_SCIENTIFIC_EXCHANGE_PROFILE.id &&
    value.version === UWM_SCIENTIFIC_EXCHANGE_PROFILE.version
  );
}
