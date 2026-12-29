import { isRecord } from '@ankhorage/utility/object';

import type { UwmRecord } from '../../../types/uwm.js';
import type { UwmEnvironmentalRecordRows } from '../../../types/uwmEnvironmental.js';

/*** Accept only the owner's complete, flat observation projection with a resolved dataset site. */
export function readUwmDatalakesRecordRows(
  selection: UwmRecord,
  result: UwmRecord,
): undefined | UwmEnvironmentalRecordRows {
  const { data } = result;
  if (
    !isDatalakesObservation(selection, result) ||
    !isRecord(data) ||
    !isRecord(data.dataset) ||
    !isRecord(data.projection) ||
    !isRecord(data.dataset.position)
  )
    return undefined;
  const dataset = data.dataset as UwmRecord;
  const projection = data.projection as UwmRecord;
  const position = dataset.position as UwmRecord;
  const source = `datalakes:${dataset.id as number}`;
  const observations = (projection.rows as unknown[]).map((row) =>
    readObservation(row, source, data.fileId as number, dataset),
  );
  if (observations.some((row) => row === undefined)) return undefined;
  return {
    source,
    sourceName: typeof dataset.title === 'string' ? dataset.title : source,
    sourceMetadata: {
      ...(isRecord(dataset.license) && typeof dataset.license.name === 'string'
        ? { license: dataset.license.name }
        : {}),
    },
    site: 'site',
    siteMetadata: { latitude: position.latitude, longitude: position.longitude },
    observations: observations.filter((row) => row !== undefined && row !== null),
  };
}

/*** Reject model, ambiguous, and unresolved series before proposing any write. */
function isDatalakesObservation(selection: UwmRecord, result: UwmRecord) {
  const { data } = result;
  if (
    result.kind !== 'dataset-series' ||
    !isRecord(data) ||
    !isRecord(data.dataset) ||
    !isRecord(data.dataset.position) ||
    !isRecord(data.projection) ||
    !Array.isArray(data.projection.rows) ||
    !isRecord(selection.values)
  )
    return false;
  return (
    data.projection.status === 'complete' &&
    data.dataset.id === selection.values.dataset_id &&
    data.dataset.dataKind === 'observation' &&
    typeof data.fileId === 'number' &&
    typeof data.dataset.position.latitude === 'number' &&
    typeof data.dataset.position.longitude === 'number'
  );
}

/*** Preserve sample index, source variable, depth, time, quality and decoded raw scalar. */
function readObservation(row: unknown, source: string, fileId: number, dataset: UwmRecord) {
  if (isRecord(row) && isRecord(row.value) && row.value.status !== 'available') return null;
  if (!isAvailableRow(row)) return undefined;
  return {
    coordinates: [source, fileId, row.sampleIndex, row.variable.axis],
    record: {
      parameter: typeof row.variable.name === 'string' ? row.variable.name : row.variable.axis,
      evidence_class: 'measured',
      value_state: 'quantified',
      value: row.value.value,
      unit: row.variable.unit,
      measured_at: row.time.observedAt,
      quality_status: 'unreviewed',
      raw_value: String(row.rawValue),
      provenance: {
        provider: 'datalakes',
        dataset,
        file_id: fileId,
        sample_index: row.sampleIndex,
        variable: row.variable,
        coordinates: row.coordinates,
        time: row.time,
        quality: row.quality,
        raw_value: row.rawValue,
      },
    },
  };
}

/*** Narrow one aligned scalar while keeping the owner projection authoritative. */
function isAvailableRow(row: unknown): row is UwmRecord & {
  coordinates: unknown[];
  quality: unknown[];
  rawValue: number;
  sampleIndex: number;
  time: UwmRecord & { observedAt: string };
  value: UwmRecord & { value: number };
  variable: UwmRecord & { axis: string; unit: string };
} {
  if (
    !isRecord(row) ||
    !isRecord(row.variable) ||
    !isRecord(row.time) ||
    !isRecord(row.site) ||
    !isRecord(row.value) ||
    typeof row.value.value !== 'number' ||
    !Number.isFinite(row.value.value) ||
    typeof row.rawValue !== 'number' ||
    typeof row.sampleIndex !== 'number' ||
    typeof row.variable.axis !== 'string' ||
    typeof row.variable.unit !== 'string' ||
    typeof row.time.observedAt !== 'string' ||
    !Array.isArray(row.coordinates) ||
    !Array.isArray(row.quality)
  )
    return false;
  return true;
}
