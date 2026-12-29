import { isRecord } from '@ankhorage/utility/object';

import type { UwmRecord } from '../../../types/uwm.js';
import type { UwmEnvironmentalRecordRows } from '../../../types/uwmEnvironmental.js';

/*** Keep measured BAFU rows with parsed JSON raw values and published source coordinates. */
export function readUwmBafuRecordRows(
  selection: UwmRecord,
  result: UwmRecord,
): undefined | UwmEnvironmentalRecordRows {
  const { data } = result;
  const { values } = selection;
  if (
    result.kind !== 'measurement-results' ||
    !isRecord(data) ||
    !isRecord(values) ||
    !Array.isArray(data.observations) ||
    !isRecord(data.source) ||
    typeof values.stationNo !== 'string'
  )
    return undefined;
  const source = 'bafu-hydrology';
  const { stationNo } = values;
  const { source: attribution } = data;
  const observations = data.observations.map((row) =>
    readObservation(row, selection.operation, stationNo, attribution),
  );
  if (observations.some((row) => row === undefined)) return undefined;
  return {
    source,
    sourceName: typeof data.source.title === 'string' ? data.source.title : source,
    sourceMetadata: {
      ...(typeof data.source.licence === 'string' ? { license: data.source.licence } : {}),
      ...(typeof data.source.url === 'string' ? { url: data.source.url } : {}),
    },
    site: stationNo,
    siteMetadata: {},
    observations: observations.filter((row) => row !== undefined && row !== null),
  };
}

/*** Validate station, table, parameter, time, and raw provenance for one measured row. */
function readObservation(row: unknown, operation: unknown, stationNo: string, source: UwmRecord) {
  if (isRecord(row) && row.valueState !== 'measured') return null;
  if (!isMeasuredRow(row, stationNo)) return undefined;
  const identity = row.sourceIdentity;
  if (
    identity.stationNo !== stationNo ||
    identity.parameterName !== row.parameter ||
    identity.timestamp !== row.timestamp ||
    identity.table !== (operation === 'live' ? 'data_live' : operation) ||
    typeof identity.table !== 'string'
  )
    return undefined;
  return {
    coordinates: ['bafu-hydrology', identity.table, stationNo, row.parameter, row.timestamp],
    record: {
      parameter: row.parameter,
      evidence_class: 'measured',
      value_state: 'quantified',
      value: row.value,
      unit: row.unit.symbol,
      measured_at: row.timestamp,
      quality_status: 'unreviewed',
      raw_value: JSON.stringify(row.rawValue.value),
      provenance: {
        source_identity: identity,
        identity_basis: 'source-coordinates',
        raw_value: row.rawValue,
        validation_status: row.validationStatus,
        source,
      },
    },
  };
}

/*** Narrow the published BAFU measurement fields before using their source identity. */
function isMeasuredRow(
  row: unknown,
  stationNo: string,
): row is UwmRecord & {
  parameter: string;
  rawValue: UwmRecord;
  sourceIdentity: UwmRecord;
  timestamp: string;
  unit: { symbol: string };
  value: number;
} {
  if (
    !isRecord(row) ||
    !isRecord(row.sourceIdentity) ||
    !isRecord(row.rawValue) ||
    !isRecord(row.unit) ||
    row.stationNo !== stationNo ||
    row.rawValue.representation !== 'parsed-json' ||
    typeof row.value !== 'number' ||
    !Number.isFinite(row.value) ||
    typeof row.parameter !== 'string' ||
    typeof row.timestamp !== 'string' ||
    typeof row.unit.symbol !== 'string'
  )
    return false;
  return true;
}
