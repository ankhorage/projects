import { UWM_SCIENTIFIC_EXCHANGE_PROFILE } from '@ankhorage/templates';
import { isRecord } from '@ankhorage/utility/object';

import type { UwmRecord } from '../../../types/uwm.js';

type Entry = Readonly<{ resource: string; status: string; records?: readonly UwmRecord[] }>;
type InternalRecord = Readonly<{
  identity: Readonly<Record<string, string>>;
  record: UwmRecord;
  relationships: Readonly<
    Record<string, Readonly<{ identity: Readonly<Record<string, string>>; resource: string }>>
  >;
  resource: string;
}>;
const IDENTITIES: Readonly<Record<string, readonly string[]>> = {
  scientific_variable: ['canonical_id'],
  variable_identifier: ['provider', 'identifier'],
  source_dataset: ['provider', 'source_id'],
  scientific_method: ['kind', 'name', 'version'],
  laboratory: ['provider', 'external_id'],
  sensor_device: ['provider', 'external_id'],
};

/*** Build the public import-compatible envelope without exposing host-generated IDs. */
export function createUwmScientificMetadataEnvelope(
  categories: Record<string, readonly unknown[]>,
  validation: unknown,
) {
  const entries = Object.values(categories)
    .flat()
    .filter(
      (entry): entry is Entry =>
        isRecord(entry) &&
        typeof entry.resource === 'string' &&
        typeof entry.status === 'string' &&
        (entry.records === undefined || Array.isArray(entry.records)),
    );
  const records = entries.flatMap(({ records: source = [], resource }) =>
    source.map((record) => ({ record, resource })),
  );
  const identities = new Map(
    records.flatMap(({ record, resource }) => {
      const identity = identityOf(resource, record);
      const id = typeof record.id === 'string' ? record.id : undefined;
      return identity && id ? [[id, { identity, resource }] as const] : [];
    }),
  );
  const converted = records.map(({ record, resource }) => convert(resource, record, identities));
  return {
    availability: categories,
    profile: {
      profile: UWM_SCIENTIFIC_EXCHANGE_PROFILE.id,
      version: UWM_SCIENTIFIC_EXCHANGE_PROFILE.version,
    },
    records: converted.flatMap((record) => (record ? [serialize(record)] : [])),
    unavailable: records.flatMap(({ resource }, index) =>
      converted.at(index)
        ? []
        : [
            {
              resource,
              status: 'unavailable',
              reason: 'portable_identity_unavailable',
            },
          ],
    ),
    validation,
  };
}

/*** Use declared provider-facing keys and never a host-generated primary key. */
function identityOf(resource: string, record: UwmRecord) {
  const fields = new Map(Object.entries(IDENTITIES)).get(resource);
  if (!fields) return undefined;
  const entries = fields.map((field) => [field, valueOf(record, field)] as const);
  return entries.every(([, value]) => typeof value === 'string' && value.trim().length > 0)
    ? (Object.fromEntries(entries) as Readonly<Record<string, string>>)
    : undefined;
}
/*** Convert only complete portable graphs; unresolved internal references stay explicitly unavailable. */
function convert(
  resource: string,
  record: UwmRecord,
  identities: ReadonlyMap<
    string,
    Readonly<{ identity: Readonly<Record<string, string>>; resource: string }>
  >,
): InternalRecord | undefined {
  const identity = identityOf(resource, record);
  if (
    !identity ||
    Object.entries(record).some(
      ([field, value]) =>
        relationship(field) && typeof value === 'string' && !identities.has(value),
    )
  )
    return undefined;
  const links = Object.fromEntries(
    Object.entries(record).flatMap(([field, value]) => {
      const target =
        relationship(field) && typeof value === 'string' ? identities.get(value) : undefined;
      return target ? [[field, target] as const] : [];
    }),
  );
  return {
    identity,
    record: Object.fromEntries(
      Object.entries(record).filter(([field]) => field !== 'id' && !(field in links)),
    ),
    relationships: links,
    resource,
  };
}
/*** Keep portable provider identifiers distinct from foreign-key relationships. */
function relationship(field: string) {
  return field.endsWith('_id') && !['canonical_id', 'external_id', 'source_id'].includes(field);
}

/*** Read one own record value without permitting inherited properties. */
function valueOf(record: UwmRecord, field: string): unknown {
  return Object.entries(record).find(([name]) => name === field)?.[1];
}
/*** Render explicit identities in the profile's public envelope form. */
function serialize(record: InternalRecord) {
  return {
    ...record,
    identity: { fields: record.identity },
    relationships: Object.fromEntries(
      Object.entries(record.relationships).map(([field, target]) => [
        field,
        { ...target, identity: { fields: target.identity } },
      ]),
    ),
  };
}
