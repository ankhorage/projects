import { createHash } from 'node:crypto';

import { UWM_SCIENTIFIC_EXCHANGE_PROFILE } from '@ankhorage/templates';
import { isRecord } from '@ankhorage/utility/object';

import type { UwmRecord } from '../../../types/uwm.js';
import type { UwmHostContext, UwmHostHandlers } from '../../../types/uwmHost.js';
import { UWM_HOST_OPERATIONS } from '../constants/uwmOperations.js';
import { uwmResponse } from '../utils/uwmResponse.js';

type Entry = Readonly<{
  identity: Readonly<{ fields: Readonly<Record<string, string>> }>;
  record: UwmRecord;
  resource: string;
  relationships?: Readonly<
    Record<
      string,
      Readonly<{
        identity: Readonly<{ fields: Readonly<Record<string, string>> }>;
        resource: string;
      }>
    >
  >;
}>;
const MAXIMUM_OBSERVATIONS = 198;

/*** Re-fetch an explicitly selected source and reconcile only supported measured NAWA rows. */
export function createUwmNawaRecordOperation(context: UwmHostContext): UwmHostHandlers {
  return {
    [UWM_HOST_OPERATIONS.nawaRecord.id]: async (request, caller) => {
      if (!isRecord(request.body) || !canRecord(request.body))
        return uwmResponse(400, 'invalid_source_record_selection');
      const retrieved = await context.invokeAsync(caller, {
        operationId: UWM_HOST_OPERATIONS.environmentalRetrieve.id,
        body: request.body,
      });
      if (retrieved.status !== 200) return retrieved;
      const rows = readNawaResults(retrieved.body);
      if (!rows) return uwmResponse(502, 'source_response_unsupported');
      if (rows.length === 0)
        return { status: 200, body: { data: { recorded: 0, status: 'missing' } } };
      if (rows.length > MAXIMUM_OBSERVATIONS) return uwmResponse(422, 'source_selection_too_large');
      const entries = createEntries(rows, request.body);
      if (!entries) return uwmResponse(422, 'source_record_unconfirmed');
      return context.invokeAsync(caller, {
        operationId: UWM_HOST_OPERATIONS.metadataImport.id,
        body: {
          profile: {
            profile: UWM_SCIENTIFIC_EXCHANGE_PROFILE.id,
            version: UWM_SCIENTIFIC_EXCHANGE_PROFILE.version,
          },
          records: entries,
        },
      });
    },
  };
}

/*** Avoid downloading a wider NAWA window than one day for a recording attempt. */
function canRecord(body: UwmRecord) {
  if (
    body.source !== 'bafu-nawa-trend' ||
    body.operation !== 'measurements.list' ||
    !isRecord(body.values)
  )
    return false;
  const { stationId, from, to } = body.values;
  return (
    typeof stationId === 'string' &&
    stationId.length > 0 &&
    typeof from === 'string' &&
    typeof to === 'string' &&
    Date.parse(to) > Date.parse(from) &&
    Date.parse(to) - Date.parse(from) <= 86_400_000
  );
}

/*** Require each owner-mapped NAWA row to retain its exact wire measurement. */
function readNawaResults(body: unknown): readonly UwmRecord[] | undefined {
  if (!isRecord(body) || !isRecord(body.data) || !Array.isArray(body.data.results))
    return undefined;
  const rawResults: readonly unknown[] = body.data.results;
  const rows: readonly unknown[] = rawResults.flatMap((result) =>
    isRecord(result) && result.kind === 'measurement-results' && Array.isArray(result.data)
      ? (result.data as unknown[])
      : [],
  );
  const valid = rows.filter(
    (row): row is UwmRecord =>
      isRecord(row) && isRecord(row.wire) && isRecord(row.value) && isRecord(row.attribution),
  );
  return valid.length === rows.length ? valid : undefined;
}

/*** Build portable source, site and observation identities for the existing reconciler. */
function createEntries(
  rows: readonly UwmRecord[],
  request: UwmRecord,
): readonly Entry[] | undefined {
  const values = isRecord(request.values) ? request.values : undefined;
  if (
    !values ||
    typeof values.stationId !== 'string' ||
    typeof values.from !== 'string' ||
    typeof values.to !== 'string'
  )
    return undefined;
  const { stationId, from, to } = values;
  const observations = rows.map((row) => toObservationEntry(row, stationId, from, to));
  if (observations.some((entry) => entry === undefined)) return undefined;
  const measurable = observations.filter((entry): entry is Entry => entry !== undefined);
  const [first] = rows;
  if (
    !first ||
    !isRecord(first.attribution) ||
    typeof first.attribution.title !== 'string' ||
    typeof first.attribution.license !== 'string'
  )
    return undefined;
  if (rows.some((row) => JSON.stringify(row.attribution) !== JSON.stringify(first.attribution)))
    return undefined;
  return [sourceEntry(first.attribution), siteEntry(stationId, rows), ...measurable];
}

/*** Preserve provider licence and title under one stable source-dataset identity. */
function sourceEntry(attribution: UwmRecord): Entry {
  return {
    resource: 'source_dataset',
    identity: { fields: { provider: 'bafu-nawa-trend', source_id: 'bafu-nawa-trend' } },
    record: {
      provider: 'bafu-nawa-trend',
      source_id: 'bafu-nawa-trend',
      name: attribution.title,
      license: attribution.license,
      ...(typeof attribution.url === 'string' ? { url: attribution.url } : {}),
    },
  };
}

/*** Resolve one NAWA sampling site by its provider-prefixed station identifier. */
function siteEntry(stationId: string, rows: readonly UwmRecord[]): Entry {
  const wire = rows.find(
    (row) => isRecord(row.wire) && typeof row.wire.stationName === 'string',
  )?.wire;
  return {
    resource: 'location',
    identity: { fields: { source_id: `bafu-nawa-trend:${stationId}` } },
    record: {
      source_id: `bafu-nawa-trend:${stationId}`,
      name: isRecord(wire) && typeof wire.stationName === 'string' ? wire.stationName : stationId,
      kind: 'sampling_point',
    },
  };
}

/*** Retain raw NAWA values and censored states without manufacturing a numeric reading. */
function toObservationEntry(
  row: UwmRecord,
  stationId: string,
  from: string,
  to: string,
): Entry | undefined {
  const source = readNawaMeasurement(row, stationId, from, to);
  if (!source) return undefined;
  const { wire, value, attribution } = source;
  const sourceRecordId = createHash('sha256').update(JSON.stringify(wire)).digest('hex');
  const record: UwmRecord = {
    source_record_id: sourceRecordId,
    parameter: wire.measuredParameter,
    evidence_class: 'measured',
    value_state: value.state,
    measured_at: wire.nawaSamplingEndTs,
    quality_status: 'unreviewed',
    raw_value: wire.measuredValue,
    ...value.fields,
    ...(typeof wire.unit === 'string' ? { unit: wire.unit } : {}),
    ...(typeof wire.nawaSamplingStartTs === 'string'
      ? { interval_start: wire.nawaSamplingStartTs }
      : {}),
    interval_end: wire.nawaSamplingEndTs,
    ...(typeof wire.deviceMethod === 'string' ? { method: wire.deviceMethod } : {}),
    provenance: { provider: 'bafu-nawa-trend', wire, attribution, mapped_value: row.value },
  };
  return {
    resource: 'environmental_observation',
    identity: { fields: { source_record_id: sourceRecordId } },
    record,
    relationships: {
      source_dataset_id: {
        resource: 'source_dataset',
        identity: { fields: { provider: 'bafu-nawa-trend', source_id: 'bafu-nawa-trend' } },
      },
      location_id: {
        resource: 'location',
        identity: { fields: { source_id: `bafu-nawa-trend:${stationId}` } },
      },
    },
  };
}

/*** Confirm the source, site, time and raw value before any metadata write. */
function readNawaMeasurement(row: UwmRecord, stationId: string, from: string, to: string) {
  const { wire, value, attribution } = row;
  if (
    !isRecord(wire) ||
    !isRecord(value) ||
    !isRecord(attribution) ||
    wire.stationId !== stationId ||
    typeof wire.nawaSamplingEndTs !== 'string' ||
    wire.nawaSamplingEndTs < from ||
    wire.nawaSamplingEndTs >= to ||
    typeof wire.measuredParameter !== 'string' ||
    typeof wire.measuredValue !== 'string'
  )
    return undefined;
  const parsed = readNawaValue(value);
  return parsed ? { wire, value: parsed, attribution } : undefined;
}

/*** Map the owner's censored-value states without inventing a measured number. */
function readNawaValue(value: UwmRecord) {
  if (value.status === 'numeric' && typeof value.value === 'number')
    return { state: 'quantified', fields: { value: value.value } };
  if (value.status === 'below-limit' && typeof value.limit === 'number')
    return { state: 'below_loq', fields: { loq: value.limit } };
  if (value.status === 'reported-zero')
    return { state: 'below_loq', fields: { qualifier: 'reported-zero' } };
  if (value.status === 'above-limit')
    return { state: 'unknown', fields: { qualifier: 'above-limit' } };
  return undefined;
}
