import { isRecord } from '@ankhorage/utility/object';

import type { UwmRecord } from '../../../types/uwm.js';
import type { UwmEnvironmentalRecordRows } from '../../../types/uwmEnvironmental.js';

/*** Preserve published UWO row provenance while admitting only measured numeric observations. */
export function readUwmUwoRecordRows(
  selection: UwmRecord,
  result: UwmRecord,
): undefined | UwmEnvironmentalRecordRows {
  const { data } = result;
  const { values } = selection;
  if (
    result.kind !== 'measurement-results' ||
    !isRecord(values) ||
    typeof values.resourceId !== 'string' ||
    typeof values.site !== 'string' ||
    !isUwoData(data, values.resourceId)
  )
    return undefined;
  const { site } = values;
  const { resourceId } = values;
  const observations = data.observations.map((row) =>
    readObservation(row, site, resourceId, data.attribution),
  );
  if (observations.some((row) => row === undefined)) return undefined;
  return {
    source: 'eawag-uwo',
    datasetId: data.datasetId,
    sourceName: data.datasetName,
    sourceMetadata: {
      ...(typeof data.license === 'string' ? { license: data.license } : {}),
      ...(typeof data.url === 'string' ? { url: data.url } : {}),
    },
    site: values.site,
    siteMetadata: {},
    observations: observations.filter((row) => row !== undefined),
  };
}

/*** Require resource identity and dataset metadata from the authorized retrieval result. */
function isUwoData(
  value: unknown,
  resourceId: string,
): value is UwmRecord & {
  datasetId: string;
  datasetName: string;
  observations: unknown[];
} {
  return (
    isRecord(value) &&
    Array.isArray(value.observations) &&
    value.resourceId === resourceId &&
    typeof value.datasetId === 'string' &&
    !!value.datasetId &&
    typeof value.datasetName === 'string' &&
    !!value.datasetName
  );
}

/*** Require the exact site and interval and retain the owner's dataset quality limitations. */
function readObservation(row: unknown, site: string, resourceId: string, attribution: unknown) {
  if (
    !isRecord(row) ||
    !isRecord(row.source) ||
    !isRecord(row.quality) ||
    row.site !== site ||
    typeof row.timestamp !== 'string' ||
    typeof row.variable !== 'string' ||
    typeof row.unit !== 'string' ||
    typeof row.source.id !== 'string' ||
    typeof row.source.sensorType !== 'string' ||
    typeof row.value !== 'number' ||
    !Number.isFinite(row.value)
  )
    return undefined;
  return {
    coordinates: [
      'eawag-uwo',
      resourceId,
      site,
      row.source.id,
      row.source.sensorType,
      row.variable,
      row.timestamp,
    ],
    record: {
      parameter: row.variable,
      evidence_class: 'measured',
      value_state: 'quantified',
      value: row.value,
      unit: row.unit,
      measured_at: row.timestamp,
      raw_value: String(row.value),
      provenance: {
        resource_id: resourceId,
        site,
        source: row.source,
        ...(typeof attribution === 'string' ? { attribution } : {}),
        quality: row.quality,
        raw_value: { representation: 'sqlite-projection', value: row.value },
        identity_basis: 'source-coordinates',
      },
    },
  };
}
