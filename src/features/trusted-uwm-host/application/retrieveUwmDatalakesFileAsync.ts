import type { ApiHandlerResponse } from '@ankhorage/api';
import {
  createDatalakesApi,
  type DatalakesDatasetResult,
  type DatalakesDownload,
  mapDatalakesDatasetResult,
  mapDatalakesObservationResult,
  mapDatalakesVariableResult,
  testEndpoint,
} from '@ankhorage/data-sources';
import { isRecord } from '@ankhorage/utility/object';

import type { CreateTrustedUwmHostInput } from '../../../types/uwm.js';
import type { UwmEnvironmentalSelection } from '../../../types/uwmEnvironmental.js';
import { uwmResponse } from '../utils/uwmResponse.js';

type Provider = NonNullable<CreateTrustedUwmHostInput['environmental']>;
const MAX_FILE_BYTES = 8 * 1024 * 1024;

/*** Read only the most recent JSON file of an identified Datalakes dataset. */
export async function retrieveUwmDatalakesFileAsync(
  provider: Provider,
  selection: UwmEnvironmentalSelection,
): Promise<ApiHandlerResponse> {
  const { dataset_id } = selection.values;
  if (Object.keys(selection.values).length !== 1 || typeof dataset_id !== 'number')
    return uwmResponse(400, 'invalid_source_selection');
  const resolved = await findRecentFileAsync(provider, dataset_id);
  if ('response' in resolved) return resolved.response;
  const api = createDatalakesApi();
  const downloaded = await testEndpoint({
    api,
    endpointId: 'download',
    operationId: 'file.download',
    values: { file_id: resolved.fileId },
    responseType: 'binary',
    maxResponseBytes: MAX_FILE_BYTES,
    fetch: provider.fetch,
  });
  if (!downloaded.ok || !downloaded.data) return uwmResponse(502, 'source_file_unavailable');
  const parsed = readDownload(downloaded.data.bytes);
  if (!parsed) return uwmResponse(502, 'source_response_unsupported');
  const variables = await readVariablesAsync(provider, dataset_id);
  if ('status' in variables) return variables;
  const mapped = mapDatalakesObservationResult({
    dataset: resolved.dataset,
    download: parsed,
    variables,
    asOf: new Date().toISOString(),
  });
  if (!mapped) return uwmResponse(502, 'source_response_unsupported');
  return {
    status: 200,
    body: {
      data: {
        source: selection.source,
        operation: selection.operation,
        status: 'retrieved',
        results: [{ kind: 'dataset-series', data: mapped }],
      },
    },
  };
}

/*** Resolve published variables before projecting the downloaded data. */
async function readVariablesAsync(provider: Provider, dataset_id: number) {
  const variablesResponse = await testEndpoint({
    api: createDatalakesApi(),
    endpointId: 'dataset-parameters',
    operationId: 'dataset-parameter.list',
    values: { dataset_id },
    fetch: provider.fetch,
  });
  if (!variablesResponse.ok || !Array.isArray(variablesResponse.data))
    return uwmResponse(502, 'source_metadata_unavailable');
  const variables = variablesResponse.data.map((wire) =>
    isRecord(wire) ? mapDatalakesVariableResult(wire) : undefined,
  );
  if (variables.some((variable) => variable === undefined))
    return uwmResponse(502, 'source_response_unsupported');
  return variables.filter((variable) => variable !== undefined);
}

/*** Resolve one recent JSON file and its dataset without trusting a client file URL. */
async function findRecentFileAsync(
  provider: Provider,
  dataset_id: number,
): Promise<
  | Readonly<{ dataset: DatalakesDatasetResult; fileId: number }>
  | Readonly<{ response: ApiHandlerResponse }>
> {
  const api = createDatalakesApi();
  const [datasetResponse, fileResponse] = await Promise.all([
    testEndpoint({
      api,
      endpointId: 'dataset',
      operationId: 'dataset.get',
      values: { dataset_id },
      fetch: provider.fetch,
    }),
    testEndpoint({
      api,
      endpointId: 'recent-file',
      operationId: 'file.get-recent',
      values: { dataset_id },
      fetch: provider.fetch,
    }),
  ]);
  if (!datasetResponse.ok || !fileResponse.ok || !isRecord(datasetResponse.data))
    return { response: uwmResponse(502, 'source_metadata_unavailable') };
  const dataset = mapDatalakesDatasetResult(datasetResponse.data, {
    asOf: new Date().toISOString(),
  });
  const file = fileResponse.data;
  if (!dataset || !isRecord(file))
    return { response: uwmResponse(502, 'source_response_unsupported') };
  if (file.datasets_id !== dataset_id || file.filetype !== 'json' || typeof file.id !== 'number')
    return { response: uwmResponse(422, 'source_file_unsupported') };
  return { dataset, fileId: file.id };
}

/*** Parse only the owner's documented JSON download projection. */
function readDownload(bytes: Uint8Array): DatalakesDownload | undefined {
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return isRecord(value) &&
      isRecord(value.dataset) &&
      typeof value.dataset.id === 'number' &&
      typeof value.dataset.file_id === 'number' &&
      isRecord(value.parameters) &&
      isRecord(value.data)
      ? (value as unknown as DatalakesDownload)
      : undefined;
  } catch {
    return undefined;
  }
}
