import type { ApiResponse } from '@ankhorage/api';
import {
  createMeteoSwissStacApi,
  decodeMeteoSwissRadarAsync,
  mapMeteoSwissRadarResult,
  type MeteoSwissRadarAsset,
  type MeteoSwissRadarDecodeResult,
  normalizeManualRestApi,
  testEndpoint,
} from '@ankhorage/data-sources';

import type {
  UwmCaller,
  UwmRadarObservation,
  UwmRadarProvider,
  UwmRadarRequest,
  UwmRadarRetrieval,
} from '../../../types/uwm.js';
import type { UwmHostContext } from '../../../types/uwmHost.js';
import { readUwmRows } from '../utils/readUwmRows.js';
import { uwmResponse } from '../utils/uwmResponse.js';

const COLLECTION = 'ch.meteoschweiz.ogd-radar-precip';
const MAX_ASSET_BYTES = 128 * 1024 * 1024;
const MAX_ASSETS = 12;

/*** Resolve a visible monitoring location and sample only bounded official radar assets. */
export async function retrieveUwmRadarAsync(
  context: UwmHostContext,
  caller: UwmCaller,
  provider: undefined | UwmRadarProvider,
  request: UwmRadarRequest,
): Promise<Readonly<{ data: UwmRadarRetrieval }> | Readonly<{ response: ApiResponse }>> {
  if (!provider) return { response: uwmResponse(503, 'radar_unavailable') };
  const location = await readLocationAsync(context, caller, request.locationId);
  if ('status' in location) return { response: location };
  const discovered = await discoverAssetsAsync(provider, request);
  if ('status' in discovered) return { response: discovered };
  const decoded: MeteoSwissRadarDecodeResult[] = [];
  // Read one asset at a time so the byte bound never multiplies across concurrent downloads.
  for (const asset of discovered) {
    const sampled = await sampleAssetAsync(provider, asset, location);
    if ('status' in sampled) return { response: sampled };
    decoded.push(sampled);
  }
  const matching = decoded.filter(
    ({ interval, product }) =>
      product === request.product &&
      Date.parse(interval.end) >= Date.parse(request.timeStart) &&
      Date.parse(interval.end) <= Date.parse(request.timeEnd),
  );
  if (matching.length === 0) return { response: uwmResponse(404, 'radar_assets_unavailable') };
  if (matching.length !== decoded.length)
    return { response: uwmResponse(502, 'radar_asset_mismatch') };
  const observations = matching.flatMap(toObservation);
  if (observations.length !== matching.length)
    return { response: uwmResponse(502, 'radar_asset_unsupported') };
  return {
    data: {
      locationId: request.locationId,
      sourceDataset: { provider: 'meteoswiss', sourceId: COLLECTION },
      observations,
    },
  };
}

/*** Require the caller-visible location's actual WGS84 coordinates. */
async function readLocationAsync(
  context: UwmHostContext,
  caller: UwmCaller,
  locationId: string,
): Promise<ApiResponse | Readonly<{ latitude: number; longitude: number }>> {
  const locationResponse = await context.invokeAsync(caller, {
    operationId: 'location.get',
    params: { id: locationId },
  });
  if (locationResponse.status === 403) return uwmResponse(403, 'forbidden');
  if (locationResponse.status === 404) return uwmResponse(404, 'location_not_found');
  if (locationResponse.status !== 200) return uwmResponse(502, 'radar_scope_unavailable');
  const [location] = readUwmRows(locationResponse);
  if (!location) return uwmResponse(404, 'location_not_found');
  const { latitude, longitude } = location;
  if (
    typeof latitude !== 'number' ||
    !Number.isFinite(latitude) ||
    Math.abs(latitude) > 90 ||
    typeof longitude !== 'number' ||
    !Number.isFinite(longitude) ||
    Math.abs(longitude) > 180
  )
    return uwmResponse(422, 'location_coordinates_unavailable');
  return { latitude, longitude };
}

/*** Expose one decoded sample and its actual source metadata. */
function toObservation(result: MeteoSwissRadarDecodeResult): readonly UwmRadarObservation[] {
  const [sample] = result.samples;
  return sample && result.samples.length === 1
    ? [
        {
          product: result.product,
          interval: result.interval,
          unit: result.unit,
          ...(result.accumulationMinutes === undefined
            ? {}
            : { accumulationMinutes: result.accumulationMinutes }),
          grid: result.grid,
          quality: result.quality,
          sample,
          asset: {
            id: result.asset.id,
            ...(result.asset.checksum === undefined ? {} : { checksum: result.asset.checksum }),
          },
          source: result.source,
        },
      ]
    : [];
}

/*** Discover exactly the requested UTC days through the published STAC descriptor. */
async function discoverAssetsAsync(
  provider: UwmRadarProvider,
  request: UwmRadarRequest,
): Promise<ApiResponse | readonly MeteoSwissRadarAsset[]> {
  const start = Date.parse(request.timeStart);
  const end = Date.parse(request.timeEnd);
  const days = [...new Set([request.timeStart.slice(0, 10), request.timeEnd.slice(0, 10)])];
  const results = await Promise.all(
    days.map(async (day) => {
      const result = await testEndpoint({
        api: createMeteoSwissStacApi(),
        endpointId: 'radar-day',
        operationId: 'radar-day.get',
        values: { itemId: `${day.replaceAll('-', '')}-ch` },
        fetch: provider.fetch,
      });
      const mapped = result.ok ? mapMeteoSwissRadarResult(result.data) : undefined;
      return mapped?.days.length === 1 && mapped.days[0]?.itemId === `${day.replaceAll('-', '')}-ch`
        ? mapped
        : undefined;
    }),
  );
  if (results.some((result) => result === undefined))
    return uwmResponse(502, 'radar_discovery_unavailable');
  const assets = results
    .flatMap((result) => result?.days ?? [])
    .flatMap((day) =>
      day.expires !== undefined && Date.parse(day.expires) <= Date.now() ? [] : day.assets,
    )
    .filter(
      (asset) =>
        asset.product === request.product &&
        asset.productTime !== undefined &&
        Date.parse(asset.productTime) >= start &&
        Date.parse(asset.productTime) <= end,
    );
  if (assets.length === 0) return uwmResponse(404, 'radar_assets_unavailable');
  if (assets.length > MAX_ASSETS) return uwmResponse(422, 'radar_window_too_large');
  return assets;
}

/*** Retrieve a server-verified STAC asset with the released byte bound, then decode one cell. */
async function sampleAssetAsync(
  provider: UwmRadarProvider,
  asset: MeteoSwissRadarAsset,
  location: Readonly<{ latitude: number; longitude: number }>,
): Promise<ApiResponse | MeteoSwissRadarDecodeResult> {
  if (!URL.canParse(asset.href)) return uwmResponse(502, 'radar_asset_unavailable');
  const url = new URL(asset.href);
  if (
    url.origin !== 'https://data.geo.admin.ch' ||
    url.username ||
    url.password ||
    !url.pathname.startsWith(`/${COLLECTION}/`) ||
    url.search ||
    url.hash
  ) {
    return uwmResponse(502, 'radar_asset_unavailable');
  }
  const api = normalizeManualRestApi({
    id: 'meteoswiss-radar-asset',
    baseUrl: url.origin,
    endpoints: [
      {
        id: 'asset',
        path: url.pathname,
        operations: [{ id: 'asset.get', intent: 'read', method: 'GET' }],
      },
    ],
  });
  const response = await testEndpoint({
    api,
    endpointId: 'asset',
    operationId: 'asset.get',
    responseType: 'binary',
    maxResponseBytes: MAX_ASSET_BYTES,
    fetch: provider.fetch,
  });
  if (!response.ok || !response.data) return uwmResponse(502, 'radar_asset_unavailable');
  try {
    return await (provider.decodeAsync ?? decodeMeteoSwissRadarAsync)({
      asset,
      bytes: response.data.bytes,
      selections: [location],
    });
  } catch (error) {
    return error instanceof Error && error.message.includes('outside')
      ? uwmResponse(422, 'location_outside_radar_coverage')
      : uwmResponse(502, 'radar_asset_unsupported');
  }
}
