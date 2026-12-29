import { isRecord } from '@ankhorage/utility/object';

import type { UwmRecord } from '../../../types/uwm.js';
import type { UwmEnvironmentalRecordRows } from '../../../types/uwmEnvironmental.js';

/*** Retain original SwissMetNet CSV tokens, station, time, and dictionary units. */
export function readUwmSmnRecordRows(
  selection: UwmRecord,
  result: UwmRecord,
): undefined | UwmEnvironmentalRecordRows {
  const { data } = result;
  const { values } = selection;
  if (
    result.kind !== 'measurement-results' ||
    !isRecord(data) ||
    !isRecord(data.file) ||
    !Array.isArray(data.readings) ||
    typeof data.granularity !== 'string' ||
    !isRecord(values) ||
    typeof values.stationId !== 'string' ||
    typeof values.assetId !== 'string'
  )
    return undefined;
  const { stationId } = values;
  const { granularity } = data;
  const observations = data.readings.flatMap((reading) =>
    isRecord(reading) && Array.isArray(reading.values)
      ? reading.values.map((value) => readObservation(value, reading, stationId, granularity, data))
      : [undefined],
  );
  if (observations.some((row) => row === undefined)) return undefined;
  return {
    source: 'meteoswiss-stac',
    sourceName: 'MeteoSwiss SwissMetNet',
    sourceMetadata: { license: 'CC-BY-4.0' },
    site: stationId,
    siteMetadata: {},
    observations: observations.filter((row) => row !== undefined && row !== null),
  };
}

/*** Require the exact source CSV field and published parameter metadata. */
function readObservation(
  value: unknown,
  reading: UwmRecord,
  stationId: string,
  granularity: string,
  data: UwmRecord,
) {
  if (isRecord(value) && value.status !== 'measured') return null;
  if (
    !isRecord(value) ||
    !isRecord(value.rawValue) ||
    reading.stationAbbreviation !== stationId ||
    typeof reading.referenceTime !== 'string' ||
    typeof value.parameterId !== 'string' ||
    typeof value.unit !== 'string' ||
    typeof value.value !== 'number' ||
    !Number.isFinite(value.value) ||
    value.rawValue.representation !== 'csv-field' ||
    typeof value.rawValue.value !== 'string'
  )
    return undefined;
  return {
    coordinates: [
      'meteoswiss-stac',
      stationId,
      granularity,
      reading.referenceTime,
      value.parameterId,
    ],
    record: {
      parameter: value.parameterId,
      evidence_class: 'measured',
      value_state: 'quantified',
      value: value.value,
      unit: value.unit,
      measured_at: reading.referenceTime,
      quality_status: 'unreviewed',
      raw_value: value.rawValue.value,
      provenance: {
        file: data.file,
        parameter: value,
        granularity: data.granularity,
        reference_time_marks: data.referenceTimeMarks,
        source: data.source,
      },
    },
  };
}
