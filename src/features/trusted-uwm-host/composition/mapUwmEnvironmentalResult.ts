import type { DataContractValue } from '@ankhorage/contracts/data';
import {
  mapBafuHistoricalObservationsResult,
  mapBafuLiveObservationsResult,
  mapBafuNawaTrendMeasurement,
  mapBafuStationMetadataResult,
  mapDatalakesDatasetResult,
  mapEawagEricDatasetResult,
  mapGeoAdminFeature,
  mapMeteoSwissSmnMetadataResult,
  mapMeteoSwissSmnStationsResult,
  mapOpenDataSwissDatasetResult,
  mapZurichHydrometricStation,
  readBafuNawaTrendResponse,
  type ZurichHydrometricStationFeature,
} from '@ankhorage/data-sources';
import { isRecord } from '@ankhorage/utility/object';

import type { UwmEnvironmentalSelection } from '../../../types/uwmEnvironmental.js';

/*** Classify provider records according to the payload actually parsed. */
export function mapUwmEnvironmentalResult(
  selection: UwmEnvironmentalSelection,
  body: DataContractValue,
  bafuLiveMaxAgeMinutes?: number,
) {
  const { source } = selection;
  if (source === 'bafu-hydrology') return mapBafu(selection.operation, body, bafuLiveMaxAgeMinutes);
  if (source === 'bafu-nawa-trend') return mapNawa(selection.operation, body);
  if (source === 'meteoswiss-stac') return mapMeteo(selection.operation, body);
  if (source === 'geo-admin-rest') return mapGeo(body);
  if (source === 'zurich-hydrometric-stations') return mapZurich(body, selection.values.COUNT);
  if (source === 'datalakes') return mapDatalakes(body);
  if (source === 'eawag-eric' || source === 'opendata-swiss')
    return mapCkan(source, selection.operation, body);
  return undefined;
}

/*** Retain the BAFU owner's reported value and validation status. */
function mapBafu(operation: string, body: DataContractValue, maxAgeMinutes?: number) {
  if (operation === 'stations') {
    const result = mapBafuStationMetadataResult(body);
    return result.ok
      ? { kind: 'site-metadata', data: result.data, diagnostics: result.diagnostics ?? [] }
      : undefined;
  }
  if (operation === 'live') {
    if (maxAgeMinutes === undefined || maxAgeMinutes <= 0) return undefined;
    const result = mapBafuLiveObservationsResult(body, {
      asOf: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      maxAgeMinutes,
    });
    return result.ok
      ? { kind: 'measurement-results', data: result.data, diagnostics: result.diagnostics ?? [] }
      : undefined;
  }
  const result = mapBafuHistoricalObservationsResult(body, {
    aggregation: 'data_10min_mean',
  });
  return result.ok
    ? { kind: 'measurement-results', data: result.data, diagnostics: result.diagnostics ?? [] }
    : undefined;
}

/*** Map measured NAWA rows, while leaving station and parameter registers as metadata. */
function mapNawa(operation: string, body: DataContractValue) {
  if (operation === 'measurements.list') {
    const result = readBafuNawaTrendResponse('data', body);
    return result.ok
      ? { kind: 'measurement-results', data: result.rows.map(mapBafuNawaTrendMeasurement) }
      : undefined;
  }
  if (operation === 'stations.list') {
    const result = readBafuNawaTrendResponse('stations', body);
    return result.ok ? { kind: 'site-metadata', data: result.rows } : undefined;
  }
  const result = readBafuNawaTrendResponse('parameters', body);
  return result.ok ? { kind: 'variable-metadata', data: result.rows } : undefined;
}

/*** STAC assets and station features are inventory, not SwissMetNet readings. */
function mapMeteo(operation: string, body: DataContractValue) {
  const result =
    operation === 'smn-collection.get'
      ? mapMeteoSwissSmnMetadataResult(body)
      : mapMeteoSwissSmnStationsResult(body);
  return result
    ? {
        kind: 'resource-metadata',
        data: result,
        status:
          'rejectedItemCount' in result && result.rejectedItemCount > 0 ? 'partial' : 'complete',
      }
    : undefined;
}

/*** Preserve feature identifiers, geometry and the requested coordinate reference. */
function mapGeo(body: DataContractValue) {
  const result = isRecord(body)
    ? mapGeoAdminFeature({ wire: body, spatialReference: '4326' })
    : undefined;
  return result ? { kind: 'geodata', data: result } : undefined;
}

/*** Report dropped unsupported WFS features as a partial result. */
function mapZurich(body: DataContractValue, count: number | string | undefined) {
  if (!isRecord(body) || !Array.isArray(body.features)) return undefined;
  const records = body.features.map((wire) =>
    isRecord(wire) && isRecord(wire.properties)
      ? mapZurichHydrometricStation(wire as unknown as ZurichHydrometricStationFeature, 'EPSG:4326')
      : undefined,
  );
  return {
    kind: 'site-metadata',
    status:
      records.some((record) => record === undefined) ||
      (typeof count === 'number' && records.length === count)
        ? 'partial'
        : 'complete',
    data: records.filter((record) => record !== undefined),
  };
}

/*** Datalakes dataset origin describes data kind; metadata is not a sampled value. */
function mapDatalakes(body: DataContractValue) {
  const result = isRecord(body)
    ? mapDatalakesDatasetResult(body, { asOf: new Date().toISOString() })
    : undefined;
  return result
    ? {
        kind: 'dataset-metadata',
        data: result,
        status:
          result.wire.licenses_id !== null &&
          result.wire.licenses_id !== undefined &&
          result.dataset.license === undefined
            ? 'partial'
            : 'complete',
      }
    : undefined;
}

/*** Let the published CKAN mappers classify resource kinds and preserve source metadata. */
function mapCkan(source: string, operation: string, body: DataContractValue) {
  if (!isRecord(body) || body.success !== true || !isRecord(body.result)) return undefined;
  const { result } = body;
  if (operation === 'package.search' && !Array.isArray(result.results)) return undefined;
  const records =
    operation === 'package.search' && Array.isArray(result.results) ? result.results : [result];
  const mapped = records.map((wire) =>
    isRecord(wire)
      ? source === 'eawag-eric'
        ? mapEawagEricDatasetResult(wire)
        : mapOpenDataSwissDatasetResult(wire)
      : undefined,
  );
  return {
    kind: 'dataset-metadata',
    status:
      mapped.some((record) => record === undefined) ||
      (typeof result.count === 'number' && result.count > records.length)
        ? 'partial'
        : 'complete',
    ...(typeof result.count === 'number' ? { totalCount: result.count } : {}),
    data: mapped.filter((record) => record !== undefined),
  };
}
