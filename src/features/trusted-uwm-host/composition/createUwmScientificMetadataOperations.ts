import { UWM_SCIENTIFIC_EXCHANGE_PROFILE } from '@ankhorage/templates';
import { isRecord } from '@ankhorage/utility/object';

import type { UwmCaller, UwmRecord } from '../../../types/uwm.js';
import type { UwmHostContext, UwmHostHandlers } from '../../../types/uwmHost.js';
import { UWM_HOST_OPERATIONS } from '../constants/uwmOperations.js';
import { createUwmScientificMetadataEnvelope } from '../domain/createUwmScientificMetadataEnvelope.js';
import { readUwmFileUpload } from '../domain/readUwmFileUpload.js';
import { reconcileUwmScientificMetadataAsync } from '../domain/reconcileUwmScientificMetadataAsync.js';
import { uwmScientificMetadataProfileFields } from '../domain/uwmScientificMetadataProfileFields.js';
import { readUwmRows } from '../utils/readUwmRows.js';
import { uwmResponse } from '../utils/uwmResponse.js';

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

/***
 * Exchange the published UWM profile without creating another scientific model.
 * Import accepts the structured profile envelope or the canonical base64 upload body with
 * `contentType: application/json` and an optional display name. Uploads retain the shared
 * 10 MiB decoded-byte limit and must contain a UTF-8 JSON profile envelope (at most 200 records).
 * Both inputs use the same profile validation, caller-scoped reconciliation and outcomes.
 */
export function createUwmScientificMetadataOperations(context: UwmHostContext): UwmHostHandlers {
  return {
    [UWM_HOST_OPERATIONS.metadataExchange.id]: async (request, caller) => {
      if (!matchesProfile(request.query)) return uwmResponse(400, 'invalid_profile');
      const scope = readScope(request.query);
      if (!scope) return uwmResponse(400, 'invalid_metadata_scope');
      const categories = await readCategoriesAsync(context, caller, scope);
      const validation = validateCompleteness(categories);
      return {
        status: 200,
        body: {
          data: {
            envelope: createUwmScientificMetadataEnvelope(categories, validation),
            profile: profileReference(),
            categories,
            validation,
          },
        },
      };
    },
    [UWM_HOST_OPERATIONS.metadataImport.id]: async (request, caller) =>
      reconcileUwmScientificMetadataAsync(context, caller, readImportBody(request.body)),
  };
}

/*** Read only entity lists declared by this host and authorized for this caller. */
async function readCategoriesAsync(
  context: UwmHostContext,
  caller: UwmCaller,
  scope: Readonly<Record<string, string>>,
) {
  return Object.fromEntries(
    await Promise.all(
      Object.entries(CATEGORY_RESOURCES).map(
        async ([category, resources]) =>
          [
            category,
            await Promise.all(
              resources.map(async (resource) => ({
                resource,
                ...(await readResourceAsync(context, caller, resource, scope)),
              })),
            ),
          ] as const,
      ),
    ),
  );
}

/*** Preserve unavailable declared operations as evidence rather than inventing records. */
async function readResourceAsync(
  context: UwmHostContext,
  caller: UwmCaller,
  resource: string,
  scope: Readonly<Record<string, string>>,
) {
  const operationId = `${resource}.list`;
  if (!context.hasOperation(operationId) || !context.isGranted(caller, operationId))
    return { status: 'unavailable' as const };
  const fields = new Set(context.fieldsOf(operationId).map(({ name }) => name));
  const dataset = ['source_dataset_id', 'dataset_version_id'].find((field) => fields.has(field));
  const site = ['location_id', 'site_id'].find((field) => fields.has(field));
  const time = [
    'measured_at',
    'observed_at',
    'analysed_at',
    'reported_at',
    'computed_at',
    'valid_from',
  ].find((field) => fields.has(field));
  const query = {
    ...(dataset ? { [`filter[${dataset}]`]: scope.dataset_id } : {}),
    ...(site ? { [`filter[${site}]`]: scope.site_id } : {}),
    ...(time
      ? { [`filter[${time}][gte]`]: scope.time_start, [`filter[${time}][lte]`]: scope.time_end }
      : {}),
  };
  const pages = await Promise.all(
    Array.from({ length: 20 }, (_, index) =>
      context.invokeAsync(caller, {
        operationId,
        query: { ...query, limit: '100', offset: String(index * 100) },
      }),
    ),
  );
  const last = pages.at(-1);
  if (!last || pages.some((response) => response.status !== 200))
    return { status: 'unavailable' as const };
  return {
    records: pages.flatMap(readUwmRows),
    status: readUwmRows(last).length === 100 ? ('partial' as const) : ('available' as const),
  };
}

/*** State the profile provenance without claiming external standard conformance. */
function profileReference() {
  return {
    id: UWM_SCIENTIFIC_EXCHANGE_PROFILE.id,
    version: UWM_SCIENTIFIC_EXCHANGE_PROFILE.version,
    published_draft: UWM_SCIENTIFIC_EXCHANGE_PROFILE.publishedDraft,
  };
}

/*** Report each requirement from its real linked resource subjects. */
function validateCompleteness(categories: Record<string, readonly unknown[]>) {
  return {
    outcome: 'observed',
    fields: UWM_SCIENTIFIC_EXCHANGE_PROFILE.fields.map((field) => ({
      ...field,
      status: completenessOf(field.id, categories),
    })),
  };
}

/*** Keep every field of one requirement on the same linked resource record. */
function completenessOf(id: string, categories: Record<string, readonly unknown[]>) {
  const requirement = uwmScientificMetadataProfileFields(id);
  const entries = Object.values(categories)
    .flat()
    .filter(
      (
        entry,
      ): entry is Readonly<{ resource: string; status: string; records?: readonly UwmRecord[] }> =>
        isRecord(entry) &&
        typeof entry.resource === 'string' &&
        typeof entry.status === 'string' &&
        requirement.resources.includes(entry.resource),
    );
  if (entries.length === 0 || entries.every((entry) => entry.status === 'unavailable'))
    return 'unavailable';
  const records = entries.flatMap((entry) => entry.records ?? []);
  if (records.length === 0) return 'missing';
  const statuses = records.map((record) => recordCompleteness(record, requirement.fields));
  if (statuses.every((status) => status === 'complete')) return 'complete';
  if (statuses.every((status) => status === 'unknown')) return 'unknown';
  if (statuses.every((status) => status === 'not_applicable')) return 'not_applicable';
  return statuses.some((status) => status === 'complete') ? 'partial' : 'missing';
}

/*** Do not label partial coordinates or unrelated versions as complete. */
function recordCompleteness(record: UwmRecord, fields: readonly string[]) {
  if (
    fields.every((field) => {
      const value = valueOf(record, field);
      return value !== undefined && value !== null && value !== '';
    })
  )
    return 'complete';
  if (record.value_state === 'unknown') return 'unknown';
  if (record.value_state === 'not_measured') return 'not_applicable';
  return 'missing';
}

/*** Require the exact published profile and version for reads and writes. */
function matchesProfile(value: unknown) {
  return (
    isRecord(value) &&
    value.profile === UWM_SCIENTIFIC_EXCHANGE_PROFILE.id &&
    value.version === UWM_SCIENTIFIC_EXCHANGE_PROFILE.version
  );
}

/*** Require an explicit bounded dataset, site and time selection for every exchange. */
function readScope(value: unknown): Readonly<Record<string, string>> | undefined {
  if (!isRecord(value)) return undefined;
  const entries = ['dataset_id', 'site_id', 'time_start', 'time_end'].map(
    (name) => [name, valueOf(value, name)] as const,
  );
  return entries.every(
    ([, candidate]) => typeof candidate === 'string' && candidate.trim().length > 0,
  )
    ? (Object.fromEntries(entries) as Readonly<Record<string, string>>)
    : undefined;
}

/*** Read one own record value without permitting inherited properties. */
function valueOf(record: Record<string, unknown>, field: string): unknown {
  return Object.entries(record).find(([name]) => name === field)?.[1];
}

/*** Decode actual uploaded JSON bytes before the existing profile validator sees the envelope. */
function readImportBody(value: unknown): unknown {
  if (!isRecord(value) || (!Object.hasOwn(value, 'base64') && !Object.hasOwn(value, 'contentType')))
    return value;
  const upload = readUwmFileUpload(value);
  if (upload?.contentType !== 'application/json') return undefined;
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(upload.bytes));
  } catch {
    return undefined;
  }
}
