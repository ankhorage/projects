import type { ApiHandlerResponse } from '@ankhorage/api';
import {
  createDatalakesApi,
  type DatalakesDatasetResult,
  type DatalakesVariableResult,
  mapDatalakesDatasetResult,
  mapDatalakesLatestValueResult,
  mapDatalakesVariableResult,
  testEndpoint,
} from '@ankhorage/data-sources';
import { isRecord } from '@ankhorage/utility/object';

import type { CreateTrustedUwmHostInput } from '../../../types/uwm.js';
import type { UwmEnvironmentalSelection } from '../../../types/uwmEnvironmental.js';
import { uwmResponse } from '../utils/uwmResponse.js';

type Provider = NonNullable<CreateTrustedUwmHostInput['environmental']>;
type Context = Readonly<{ dataset: DatalakesDatasetResult; variable: DatalakesVariableResult }>;

/*** Resolve one Datalakes latest value with its published dataset and variable context. */
export async function retrieveUwmDatalakesLatestAsync(
  provider: Provider,
  selection: UwmEnvironmentalSelection,
): Promise<ApiHandlerResponse> {
  const { dataset_id, axis } = selection.values;
  if (
    Object.keys(selection.values).some((name) => !['axis', 'dataset_id'].includes(name)) ||
    typeof dataset_id !== 'number' ||
    typeof axis !== 'string' ||
    !/^[A-Za-z0-9_-]{1,40}$/.test(axis)
  )
    return uwmResponse(400, 'invalid_source_selection');
  const resolved = await readContextAsync(provider, dataset_id, axis);
  if ('response' in resolved) return resolved.response;
  const latestResponse = await testEndpoint({
    api: createDatalakesApi(),
    endpointId: 'latest-value',
    operationId: 'value.get-latest',
    values: { dataset_id, axis },
    fetch: provider.fetch,
  });
  if (!latestResponse.ok || !isRecord(latestResponse.data))
    return uwmResponse(502, 'source_value_unavailable');
  const mapped = mapDatalakesLatestValueResult({
    ...resolved.data,
    latest: latestResponse.data,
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
        results: [{ kind: kindOf(mapped), data: mapped }],
      },
    },
  };
}

/*** Keep unknown dataset origin distinct from observations and model outputs. */
function kindOf(mapped: NonNullable<ReturnType<typeof mapDatalakesLatestValueResult>>) {
  if (mapped.value.status !== 'available') return 'value-status';
  if (mapped.dataset.dataKind === 'model') return 'modelled-value';
  if (mapped.dataset.dataKind === 'observation' && mapped.observedAt) return 'measured-observation';
  return 'unknown-value';
}

/*** Read the dataset and its matching variable before requesting a value. */
async function readContextAsync(
  provider: Provider,
  dataset_id: number,
  axis: string,
): Promise<Readonly<{ data: Context }> | Readonly<{ response: ApiHandlerResponse }>> {
  const api = createDatalakesApi();
  const metadata = await Promise.all([
    testEndpoint({
      api,
      endpointId: 'dataset',
      operationId: 'dataset.get',
      values: { dataset_id },
      fetch: provider.fetch,
    }),
    testEndpoint({
      api,
      endpointId: 'dataset-parameters',
      operationId: 'dataset-parameter.list',
      values: { dataset_id },
      fetch: provider.fetch,
    }),
  ]);
  const [datasetResponse, variablesResponse] = metadata;
  if (!datasetResponse.ok || !variablesResponse.ok)
    return { response: uwmResponse(502, 'source_metadata_unavailable') };
  const dataset = isRecord(datasetResponse.data)
    ? mapDatalakesDatasetResult(datasetResponse.data, { asOf: new Date().toISOString() })
    : undefined;
  if (!dataset || !Array.isArray(variablesResponse.data))
    return { response: uwmResponse(502, 'source_response_unsupported') };
  const variables = variablesResponse.data
    .map((wire) => (isRecord(wire) ? mapDatalakesVariableResult(wire) : undefined))
    .filter((item) => item?.variable.axis === axis);
  if (variables.length !== 1) return { response: uwmResponse(422, 'source_variable_unresolved') };
  const [variable] = variables;
  return variable
    ? { data: { dataset, variable } }
    : { response: uwmResponse(422, 'source_variable_unresolved') };
}
