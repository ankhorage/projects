import type { ApiOperationBinding, ApiResponse } from '@ankhorage/api';
import type { DatabaseDataSourceConfig } from '@ankhorage/contracts/data';
import type { DbCollectionDefinition } from '@ankhorage/contracts/db';
import { isRecord } from '@ankhorage/utility/object';

import type { UwmRecord } from '../../../types/uwm.js';
import { UWM_ACTOR_FIELDS, UWM_FILE_URI_PREFIX } from '../constants/uwmHost.js';
import { uwmResponse } from '../utils/uwmResponse.js';

interface PrepareUwmWriteInput {
  readonly actorId: string;
  readonly binding: ApiOperationBinding;
  readonly body: unknown;
  readonly dataSource: DatabaseDataSourceConfig;
  readonly canWriteAsync: (collection: string, record: UwmRecord) => Promise<boolean>;
  readonly ownsFile: (uri: string) => boolean;
  readonly readRecordAsync: (collection: string, id: string) => Promise<null | UwmRecord>;
}

type Prepared = Readonly<{ body: unknown }> | Readonly<{ response: ApiResponse }>;

type UwmReference = Readonly<{
  collection: string;
  id: string;
  field?: string;
}>;

const DATASET_VERSION_PUBLICATION_FIELDS = [
  'provider',
  'license',
  'version',
  'representation',
  'file_name',
  'uri',
  'checksum',
] as const;

/***
 * Authorize the content of one insert or update and derive its audit actor from the caller. Every
 * referenced record must be visible, file references must belong to the project and a publication
 * may only copy an approved source.
 */
export async function prepareUwmWriteAsync(input: PrepareUwmWriteInput): Promise<Prepared> {
  const { binding, body, dataSource } = input;
  const collection = dataSource.collections?.[binding.operation.database?.collection ?? ''];
  if (!collection) return { response: uwmResponse(403, 'forbidden') };
  const create = binding.operation.intent === 'create';
  const records: readonly unknown[] = create && Array.isArray(body) ? body : [body];
  const prepared: unknown[] = [];
  for (const value of records) {
    // Anything that is not an object is left to the API's own input validation.
    if (!isRecord(value)) return { body };
    const record = create ? stampActor(collection, value, input.actorId) : value;
    if (!create && UWM_ACTOR_FIELDS.some((name) => Object.hasOwn(record, name))) {
      return { response: uwmResponse(400, 'actor_is_server_derived') };
    }
    const denied = await checkRecordAsync(input, collection.name, record, create);
    if (denied) return { response: denied };
    prepared.push(record);
  }
  return { body: create && Array.isArray(body) ? prepared : prepared[0] };
}

/*** Replace every declared actor field with the authenticated actor. */
function stampActor(collection: DbCollectionDefinition, record: UwmRecord, actorId: string) {
  const actors = collection.fields
    .filter(({ name }) => UWM_ACTOR_FIELDS.includes(name))
    .map(({ name }) => [name, actorId] as const);
  return { ...record, ...Object.fromEntries(actors) };
}

/*** Check file ownership, referenced visibility, publication state and the write policy. */
async function checkRecordAsync(
  input: PrepareUwmWriteInput,
  collection: string,
  record: UwmRecord,
  create: boolean,
): Promise<ApiResponse | undefined> {
  const { uri } = record;
  if (typeof uri === 'string' && uri.startsWith(UWM_FILE_URI_PREFIX) && !input.ownsFile(uri)) {
    return uwmResponse(403, 'forbidden');
  }
  const published = readStrings(input.dataSource, 'publishedCollections').includes(collection);
  for (const reference of readReferences(input.dataSource, collection, record)) {
    const source = await input.readRecordAsync(reference.collection, reference.id);
    if (!source) return uwmResponse(403, 'forbidden');
    if (published && !isPublishable(source, record, reference.field)) {
      return uwmResponse(409, 'source_not_publishable');
    }
  }
  // Updates are decided against the stored record by the scoped adapter.
  return create && !(await input.canWriteAsync(collection, record))
    ? uwmResponse(403, 'forbidden')
    : undefined;
}

/*** Require an approved source, unchanged report text, and authoritative dataset-version fields. */
function isPublishable(
  source: UwmRecord,
  copy: UwmRecord,
  referenceField: string | undefined,
): boolean {
  if (typeof source.status === 'string' && source.status !== 'approved') return false;
  const copied = new Map(Object.entries(copy));
  const preservesReportText = Object.entries(source).every(
    ([name, value]) =>
      !['body', 'title'].includes(name) || typeof value !== 'string' || copied.get(name) === value,
  );
  return (
    preservesReportText &&
    (referenceField !== 'dataset_version_id' || copiesDatasetVersion(source, copied))
  );
}

/*** Require every immutable dataset-version publication field to be present and equal to its source. */
function copiesDatasetVersion(source: UwmRecord, copy: ReadonlyMap<string, unknown>): boolean {
  const sourceFields = new Map(Object.entries(source));
  return DATASET_VERSION_PUBLICATION_FIELDS.every(
    (field) =>
      typeof sourceFields.get(field) === 'string' && copy.get(field) === sourceFields.get(field),
  );
}

/*** List the records named by declared relationships and by the polymorphic subject fields. */
function readReferences(
  dataSource: DatabaseDataSourceConfig,
  collection: string,
  record: UwmRecord,
): readonly UwmReference[] {
  const metadata = isRecord(dataSource.metadata) ? dataSource.metadata : {};
  const relationships: readonly unknown[] = Array.isArray(metadata.relationships)
    ? metadata.relationships
    : [];
  const declared = relationships.filter(isRecord).flatMap((relationship) => {
    if (relationship.collection !== collection || typeof relationship.field !== 'string') return [];
    const id = new Map(Object.entries(record)).get(relationship.field);
    return typeof id === 'string' && typeof relationship.references === 'string'
      ? [{ collection: relationship.references, field: relationship.field, id }]
      : [];
  });
  const { subject_collection: subject, subject_id: subjectId } = record;
  return typeof subject === 'string' && typeof subjectId === 'string'
    ? [...declared, { collection: subject, id: subjectId }]
    : declared;
}

/*** Read one string list from the declared data source metadata. */
function readStrings(dataSource: DatabaseDataSourceConfig, key: string): readonly string[] {
  const metadata = isRecord(dataSource.metadata) ? dataSource.metadata : {};
  const value = new Map(Object.entries(metadata)).get(key);
  return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];
}
