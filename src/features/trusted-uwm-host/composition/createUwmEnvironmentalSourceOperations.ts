import {
  createBafuHistoricalObservationsRequest,
  createBafuLiveObservationsRequest,
  createBafuNawaTrendDataRequests,
  createBafuNawaTrendParametersRequest,
  createBafuNawaTrendStationsRequest,
  createBafuStationMetadataRequest,
  createEawagEricApi,
  testEndpoint,
} from '@ankhorage/data-sources';
import { createUrbanWaterMonitorOfficialEnvironmentalDataSources } from '@ankhorage/templates';
import { isRecord } from '@ankhorage/utility/object';

import type { CreateTrustedUwmHostInput } from '../../../types/uwm.js';
import type { UwmEnvironmentalSelection } from '../../../types/uwmEnvironmental.js';
import type { UwmHostHandlers } from '../../../types/uwmHost.js';
import { retrieveUwmDatalakesFileAsync } from '../application/retrieveUwmDatalakesFileAsync.js';
import { retrieveUwmDatalakesLatestAsync } from '../application/retrieveUwmDatalakesLatestAsync.js';
import { retrieveUwmSmnReadingsAsync } from '../application/retrieveUwmSmnReadingsAsync.js';
import { retrieveUwmUwo } from '../application/retrieveUwmUwo.js';
import { UWM_HOST_OPERATIONS } from '../constants/uwmOperations.js';
import { uwmResponse } from '../utils/uwmResponse.js';

import { mapUwmEnvironmentalResult } from './mapUwmEnvironmentalResult.js';

type Provider = NonNullable<CreateTrustedUwmHostInput['environmental']>;

const APIS = {
  ...createUrbanWaterMonitorOfficialEnvironmentalDataSources().apis,
  'eawag-eric': createEawagEricApi(),
};
const ALLOWED: Readonly<Record<string, readonly string[]>> = {
  'bafu-hydrology': ['stations', 'live', 'data_10min_mean'],
  'bafu-nawa-trend': ['measurements.list', 'stations.list', 'parameters.list'],
  'meteoswiss-stac': ['smn-collection.get', 'smn-station.list', 'smn-station.get', 'smn-readings'],
  'geo-admin-rest': ['feature.get'],
  'zurich-hydrometric-stations': ['station.list'],
  'opendata-swiss': ['package.search', 'package.show'],
  datalakes: ['dataset.get', 'value.get-latest', 'file.get-recent-json'],
  'eawag-eric': ['package.search', 'package.show'],
  'eawag-uwo': ['field-observations'],
};

/*** Retrieve only allowlisted, bounded published provider operations through the owner executor. */
export function createUwmEnvironmentalSourceOperations(
  provider: Provider | undefined,
): UwmHostHandlers {
  return {
    [UWM_HOST_OPERATIONS.environmentalRetrieve.id]: (request) =>
      retrieveSourceAsync(provider, request.body),
  };
}

/*** Execute a validated selection without accepting a client-supplied URL. */
async function retrieveSourceAsync(provider: Provider | undefined, body: unknown) {
  const selection = readSelection(body);
  if (!selection) return uwmResponse(400, 'invalid_source_selection');
  if (!provider) return uwmResponse(503, 'source_provider_unavailable');
  if (selection.source === 'eawag-uwo') return retrieveUwmUwo(provider, selection);
  if (
    selection.source === 'bafu-hydrology' &&
    selection.operation === 'live' &&
    !hasLiveFreshness(provider)
  )
    return uwmResponse(503, 'source_freshness_unconfigured');
  if (selection.source === 'meteoswiss-stac' && selection.operation === 'smn-readings')
    return retrieveUwmSmnReadingsAsync(provider, selection);
  if (selection.source === 'datalakes' && selection.operation === 'value.get-latest')
    return retrieveUwmDatalakesLatestAsync(provider, selection);
  if (selection.source === 'datalakes' && selection.operation === 'file.get-recent-json')
    return retrieveUwmDatalakesFileAsync(provider, selection);
  return executeConfiguredCallsAsync(provider, selection);
}

/*** Require the host owner to choose a positive live-data staleness threshold. */
function hasLiveFreshness(provider: Provider) {
  const value = provider.bafuLiveMaxAgeMinutes;
  return value !== undefined && Number.isFinite(value) && value > 0;
}

/*** Execute a bounded sequence of published operations and preserve incomplete results. */
async function executeConfiguredCallsAsync(
  provider: Provider,
  selection: UwmEnvironmentalSelection,
) {
  const calls = createCalls(selection);
  if (!calls) return uwmResponse(400, 'invalid_source_selection');
  const results: unknown[] = [];
  for (const call of calls) {
    const response = await testEndpoint({
      ...call,
      fetch: provider.fetch,
      ...(provider.credentialResolver ? { credentialResolver: provider.credentialResolver } : {}),
    });
    if (!response.ok || response.data === undefined)
      return {
        status: 502,
        body: {
          error: { code: 'source_retrieval_incomplete' },
          data: { source: selection.source, operation: selection.operation, results },
        },
      };
    const mapped = mapUwmEnvironmentalResult(
      selection,
      response.data,
      provider.bafuLiveMaxAgeMinutes,
    );
    if (!mapped) return uwmResponse(502, 'source_response_unsupported');
    results.push(mapped);
  }
  return {
    status: 200,
    body: {
      data: {
        source: selection.source,
        operation: selection.operation,
        results,
        status: 'retrieved',
      },
    },
  };
}

/*** Require scalar declared parameters and a bounded exact operation. */
function readSelection(value: unknown): undefined | UwmEnvironmentalSelection {
  if (!isRecord(value) || typeof value.source !== 'string' || typeof value.operation !== 'string')
    return undefined;
  if (!ALLOWED[value.source]?.includes(value.operation)) return undefined;
  const values = value.values === undefined ? {} : value.values;
  if (!isRecord(values) || Object.keys(values).length > 8) return undefined;
  const entries = Object.entries(values);
  if (
    entries.some(
      ([name, item]) =>
        !/^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(name) ||
        !(
          (typeof item === 'string' && item.length <= 200) ||
          (typeof item === 'number' &&
            Number.isSafeInteger(item) &&
            item >= 0 &&
            item <= 1_000_000_000)
        ),
    )
  )
    return undefined;
  return {
    source: value.source,
    operation: value.operation,
    values: Object.fromEntries(entries) as Record<string, number | string>,
  };
}

/*** Build only fixed provider definitions and approved operation inputs. */
function createCalls(selection: UwmEnvironmentalSelection) {
  const { source, operation, values } = selection;
  if (source === 'bafu-hydrology') return bafuCalls(operation, values);
  if (source === 'bafu-nawa-trend') return nawaCalls(operation, values);
  const api = new Map(Object.entries(APIS)).get(source);
  if (!api) return undefined;
  const match = Object.values(api.endpoints).find((endpoint) =>
    Object.values(endpoint.operations).some((item) => item.id === operation),
  );
  if (!match) return undefined;
  const config = Object.values(match.operations).find((item) => item.id === operation);
  const parameters = config?.request?.parameters ?? [];
  if (Object.keys(values).some((name) => !parameters.some((parameter) => parameter.name === name)))
    return undefined;
  if (!boundedRestValues(source, operation, values)) return undefined;
  return [{ api, endpointId: match.id, operationId: operation, values }];
}

/*** Limit catalogue pages and reject implicit unrestricted spatial or file reads. */
function boundedRestValues(
  source: string,
  operation: string,
  values: Readonly<Record<string, number | string>>,
) {
  if (operation.startsWith('package.')) return boundedCatalogueValues(source, operation, values);
  if (operation === 'feature.get' || operation === 'station.list')
    return boundedSpatialValues(operation, values);
  if (operation === 'smn-station.list')
    return (
      Object.keys(values).every((name) => ['cursor', 'limit'].includes(name)) &&
      typeof values.limit === 'number' &&
      values.limit <= 100
    );
  if (operation === 'smn-station.get')
    return Object.keys(values).length === 1 && typeof values.stationId === 'string';
  if (operation === 'dataset.get')
    return Object.keys(values).length === 1 && typeof values.dataset_id === 'number';
  return operation === 'smn-collection.get' && Object.keys(values).length === 0;
}

/*** Apply published CKAN search paging where the provider exposes it. */
function boundedCatalogueValues(
  source: string,
  operation: string,
  values: Readonly<Record<string, number | string>>,
) {
  if (operation === 'package.search')
    return (
      Object.keys(values).every((name) =>
        source === 'opendata-swiss' ? ['q', 'rows', 'start'].includes(name) : name === 'q',
      ) &&
      typeof values.q === 'string' &&
      values.q.trim().length >= 3 &&
      (source !== 'opendata-swiss' ||
        (typeof values.rows === 'number' &&
          values.rows <= 100 &&
          typeof values.start === 'number' &&
          values.start <= 1000))
    );
  if (operation === 'package.show')
    return (
      Object.keys(values).length === 1 && typeof values.id === 'string' && values.id.length > 0
    );
  return false;
}

/*** Keep geospatial requests to one identified feature or a small WFS page. */
function boundedSpatialValues(
  operation: string,
  values: Readonly<Record<string, number | string>>,
) {
  if (operation === 'station.list')
    return (
      Object.keys(values).every((name) => ['COUNT', 'STARTINDEX'].includes(name)) &&
      values.COUNT !== undefined &&
      Number(values.COUNT) <= 100 &&
      values.STARTINDEX !== undefined &&
      Number(values.STARTINDEX) <= 1000
    );
  if (operation === 'feature.get')
    return (
      Object.keys(values).every((name) =>
        ['featureId', 'geometryFormat', 'layerId', 'sr'].includes(name),
      ) &&
      typeof values.layerId === 'string' &&
      typeof values.featureId === 'string' &&
      values.sr === '4326' &&
      values.geometryFormat === 'geojson'
    );
  return false;
}

/*** Use the owner's GraphQL request creators for bounded BAFU selections. */
function bafuCalls(operation: string, values: UwmEnvironmentalSelection['values']) {
  if (
    Object.keys(values).some(
      (name) => !['stationNo', ...(operation === 'stations' ? [] : ['from', 'to'])].includes(name),
    )
  )
    return undefined;
  const { stationNo } = values;
  if (operation === 'stations') {
    if (typeof stationNo !== 'string' || !/^\d{4}$/.test(stationNo)) return undefined;
    return [createBafuStationMetadataRequest({ stationNos: [stationNo] })];
  }
  if (typeof stationNo !== 'string' || !/^\d{4}$/.test(stationNo)) return undefined;
  const { from } = values;
  const { to } = values;
  if (typeof from !== 'string' || typeof to !== 'string' || !boundedTime(from, to))
    return undefined;
  const input = { stationNo, from, to };
  return [
    operation === 'live'
      ? createBafuLiveObservationsRequest(input)
      : createBafuHistoricalObservationsRequest({ ...input, aggregation: 'data_10min_mean' }),
  ];
}

/*** Let the NAWA owner split a short time selection into its published request windows. */
function nawaCalls(operation: string, values: UwmEnvironmentalSelection['values']) {
  const allowed =
    operation === 'measurements.list'
      ? ['stationId', 'from', 'to']
      : operation === 'parameters.list'
        ? ['stationId', 'parameterId']
        : ['stationId'];
  if (Object.keys(values).some((name) => !allowed.includes(name))) return undefined;
  const { stationId } = values;
  if (typeof stationId !== 'string' || stationId.length === 0) return undefined;
  if (operation === 'stations.list')
    return [createBafuNawaTrendStationsRequest({ stationIds: [stationId] })];
  if (operation === 'parameters.list') {
    const { parameterId } = values;
    return typeof parameterId === 'string'
      ? [createBafuNawaTrendParametersRequest({ parameterIds: [parameterId] })]
      : undefined;
  }
  const { from, to } = values;
  if (typeof from !== 'string' || typeof to !== 'string' || !boundedTime(from, to))
    return undefined;
  const requests = createBafuNawaTrendDataRequests({ from, to, stationIds: [stationId] });
  return requests.length <= 7 ? requests : undefined;
}

/*** Require an ISO UTC interval of at most seven days. */
function boundedTime(from: string, to: string): boolean {
  return (
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(from) &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(to) &&
    Date.parse(to) > Date.parse(from) &&
    Date.parse(to) - Date.parse(from) <= 7 * 86_400_000
  );
}
