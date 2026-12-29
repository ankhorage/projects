import type { ApiHandlerResponse } from '@ankhorage/api';
import {
  createMeteoSwissSmnFileRequest,
  createMeteoSwissStacApi,
  mapMeteoSwissParametersCsv,
  mapMeteoSwissSmnMetadataResult,
  mapMeteoSwissSmnReadingsCsv,
  mapMeteoSwissSmnStationsResult,
  type MeteoSwissAsset,
  type MeteoSwissParameter,
  testEndpoint,
} from '@ankhorage/data-sources';

import type { CreateTrustedUwmHostInput } from '../../../types/uwm.js';
import type { UwmEnvironmentalSelection } from '../../../types/uwmEnvironmental.js';
import { uwmResponse } from '../utils/uwmResponse.js';

type Provider = NonNullable<CreateTrustedUwmHostInput['environmental']>;
type SmnSelection = Readonly<{ assetId: string; from: string; stationId: string; to: string }>;
const MAX_CSV_BYTES = 8 * 1024 * 1024;

/*** Fetch one STAC-discovered SwissMetNet CSV through the owner's bounded executor. */
export async function retrieveUwmSmnReadingsAsync(
  provider: Provider,
  selection: UwmEnvironmentalSelection,
): Promise<ApiHandlerResponse> {
  const query = readSelection(selection.values);
  if (!query) return uwmResponse(400, 'invalid_source_selection');
  const discovered = await findAssetAsync(provider, query);
  if ('response' in discovered) return discovered.response;
  const parameters = await readParametersAsync(provider);
  if ('status' in parameters) return parameters;
  const result = await readAssetAsync(provider, discovered.asset, query, parameters);
  if ('status' in result) return result;
  return {
    status: 200,
    body: {
      data: {
        source: selection.source,
        operation: selection.operation,
        status: 'retrieved',
        results: [
          {
            kind: 'measurement-results',
            status: result.rejectedLines.length > 0 ? 'partial' : 'complete',
            data: result,
          },
        ],
      },
    },
  };
}

/*** Read the collection's published parameter dictionary for units and descriptions. */
async function readParametersAsync(provider: Provider) {
  const collection = await testEndpoint({
    api: createMeteoSwissStacApi(),
    endpointId: 'smn-collection',
    operationId: 'smn-collection.get',
    values: {},
    fetch: provider.fetch,
  });
  const metadata = mapMeteoSwissSmnMetadataResult(collection.ok ? collection.data : undefined);
  const assets = metadata?.assets.filter((asset) => /parameters.*\.csv$/.test(asset.id));
  if (!collection.ok || assets?.length !== 1)
    return uwmResponse(502, 'source_metadata_unavailable');
  const [asset] = assets;
  if (!asset) return uwmResponse(502, 'source_metadata_unavailable');
  const request = (() => {
    try {
      return createMeteoSwissSmnFileRequest(asset);
    } catch {
      return undefined;
    }
  })();
  if (!request) return uwmResponse(502, 'source_metadata_unavailable');
  const file = await testEndpoint({
    ...request,
    responseType: 'binary',
    maxResponseBytes: MAX_CSV_BYTES,
    fetch: provider.fetch,
  });
  const parameters =
    file.ok && file.data
      ? mapMeteoSwissParametersCsv(new TextDecoder('windows-1252').decode(file.data.bytes))
      : undefined;
  return parameters ?? uwmResponse(502, 'source_metadata_unavailable');
}

/*** Bound an identified station CSV to a one-day UTC interval. */
function readSelection(values: UwmEnvironmentalSelection['values']): SmnSelection | undefined {
  const { stationId, assetId, from, to } = values;
  if (
    Object.keys(values).some((name) => !['assetId', 'from', 'stationId', 'to'].includes(name)) ||
    typeof stationId !== 'string' ||
    !/^[a-z0-9]{2,12}$/.test(stationId) ||
    typeof assetId !== 'string' ||
    !/^ogd-smn_[a-z0-9_-]+\.csv$/.test(assetId) ||
    typeof from !== 'string' ||
    typeof to !== 'string' ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(from) ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(to) ||
    Date.parse(to) <= Date.parse(from) ||
    Date.parse(to) - Date.parse(from) > 86_400_000
  )
    return undefined;
  return { stationId, assetId, from, to };
}

/*** Resolve only an asset actually published on the selected STAC station item. */
async function findAssetAsync(
  provider: Provider,
  query: SmnSelection,
): Promise<Readonly<{ asset: MeteoSwissAsset }> | Readonly<{ response: ApiHandlerResponse }>> {
  const response = await testEndpoint({
    api: createMeteoSwissStacApi(),
    endpointId: 'smn-station',
    operationId: 'smn-station.get',
    values: { stationId: query.stationId },
    fetch: provider.fetch,
  });
  if (!response.ok || response.data === undefined)
    return { response: uwmResponse(502, 'source_asset_unavailable') };
  const stations = mapMeteoSwissSmnStationsResult(response.data);
  if (!stations) return { response: uwmResponse(502, 'source_response_unsupported') };
  const asset = stations.stations
    .find((station) => station.stationId === query.stationId)
    ?.assets.find((item) => item.id === query.assetId);
  return asset ? { asset } : { response: uwmResponse(404, 'source_asset_unavailable') };
}

/*** Decode at most eight megabytes as the provider's Windows-1252 CSV. */
async function readAssetAsync(
  provider: Provider,
  asset: MeteoSwissAsset,
  query: SmnSelection,
  parameters: readonly MeteoSwissParameter[],
) {
  const request = (() => {
    try {
      return createMeteoSwissSmnFileRequest(asset);
    } catch {
      return undefined;
    }
  })();
  if (!request) return uwmResponse(502, 'source_asset_unsupported');
  const file = await testEndpoint({
    ...request,
    responseType: 'binary',
    maxResponseBytes: MAX_CSV_BYTES,
    fetch: provider.fetch,
  });
  if (!file.ok || !file.data) return uwmResponse(502, 'source_asset_unavailable');
  const mapped = mapMeteoSwissSmnReadingsCsv({
    asset,
    csv: new TextDecoder('windows-1252').decode(file.data.bytes),
    parameters,
    ...(file.data.response.headers ? { headers: file.data.response.headers } : {}),
  });
  if (!mapped) return uwmResponse(502, 'source_response_unsupported');
  return {
    ...mapped,
    readings: mapped.readings.filter(
      (reading) =>
        reading.stationAbbreviation.toLowerCase() === query.stationId &&
        Date.parse(reading.referenceTime) >= Date.parse(query.from) &&
        Date.parse(reading.referenceTime) < Date.parse(query.to),
    ),
  };
}
