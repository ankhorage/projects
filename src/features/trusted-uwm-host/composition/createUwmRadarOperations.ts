import { isRecord } from '@ankhorage/utility/object';

import type {
  UwmCaller,
  UwmRadarObservation,
  UwmRadarProvider,
  UwmRadarRetrieval,
  UwmRecord,
} from '../../../types/uwm.js';
import type { UwmHostContext, UwmHostHandlers } from '../../../types/uwmHost.js';
import { retrieveUwmRadarAsync } from '../application/retrieveUwmRadarAsync.js';
import { UWM_HOST_OPERATIONS } from '../constants/uwmOperations.js';
import { readUwmRadarRequest } from '../domain/readUwmRadarRequest.js';
import { readUwmRows } from '../utils/readUwmRows.js';
import { uwmResponse } from '../utils/uwmResponse.js';

const CREATE = 'environmental_observation.create';
const SOURCE_GET = 'source_dataset.get';

/*** Add separately granted radar retrieval and explicit recording to the trusted UWM host. */
export function createUwmRadarOperations(
  context: UwmHostContext,
  provider: undefined | UwmRadarProvider,
): UwmHostHandlers {
  return {
    [UWM_HOST_OPERATIONS.radarRetrieve.id]: async (request, caller) => {
      const query = readUwmRadarRequest(request.body);
      if (!query) return uwmResponse(400, 'invalid_radar_request');
      const result = await retrieveUwmRadarAsync(context, caller, provider, query);
      return 'response' in result ? result.response : { status: 200, body: { data: result.data } };
    },
    [UWM_HOST_OPERATIONS.radarRecord.id]: async (request, caller) => {
      const query = readUwmRadarRequest(request.body);
      const sourceDatasetId = isRecord(request.body) ? request.body.sourceDatasetId : undefined;
      if (
        !query ||
        typeof sourceDatasetId !== 'string' ||
        !/^[\da-f-]{36}$/i.test(sourceDatasetId)
      ) {
        return uwmResponse(400, 'invalid_radar_request');
      }
      if (!context.isGranted(caller, CREATE) || !context.isGranted(caller, SOURCE_GET))
        return uwmResponse(403, 'forbidden');
      const source = await context.invokeAsync(caller, {
        operationId: SOURCE_GET,
        params: { id: sourceDatasetId },
      });
      if (source.status === 403) return uwmResponse(403, 'forbidden');
      if (source.status === 404) return uwmResponse(404, 'source_dataset_not_found');
      if (source.status !== 200) return uwmResponse(502, 'radar_scope_unavailable');
      const [dataset] = readUwmRows(source);
      if (!dataset) return uwmResponse(404, 'source_dataset_not_found');
      if (
        dataset.provider !== 'meteoswiss' ||
        dataset.source_id !== 'ch.meteoschweiz.ogd-radar-precip'
      )
        return uwmResponse(422, 'radar_source_dataset_mismatch');
      const retrieved = await retrieveUwmRadarAsync(context, caller, provider, query);
      if ('response' in retrieved) return retrieved.response;
      return recordObservationsAsync(context, caller, retrieved.data, sourceDatasetId);
    },
  };
}

/*** Preflight every normalized insert, then use the authorized generated-field write path. */
async function recordObservationsAsync(
  context: UwmHostContext,
  caller: UwmCaller,
  retrieval: UwmRadarRetrieval,
  sourceDatasetId: string,
) {
  const records = retrieval.observations.map((observation) =>
    toObservationRecord(retrieval.locationId, sourceDatasetId, observation),
  );
  for (const body of records) {
    const checked = await context.invokeAsync(
      caller,
      { operationId: CREATE, body },
      { dryRun: true },
    );
    if (checked.status !== 201) return uwmResponse(422, 'radar_observation_rejected');
  }
  const written: UwmRecord[] = [];
  for (const body of records) {
    const result = await context.invokeAsync(caller, { operationId: CREATE, body });
    if (result.status !== 201) {
      return {
        status: 500,
        body: { error: { code: 'radar_record_incomplete', recorded_count: written.length } },
      };
    }
    written.push(...readUwmRows(result));
  }
  return { status: 201, body: { data: { recorded: written.length, observations: written } } };
}

/*** Preserve the decoded cell status and ODIM facts in the existing observation model. */
function toObservationRecord(
  locationId: string,
  sourceDatasetId: string,
  observation: UwmRadarObservation,
): UwmRecord {
  const { sample } = observation;
  const { value } = sample;
  const quantified = value.status === 'measured' || value.status === 'zero';
  return {
    location_id: locationId,
    source_dataset_id: sourceDatasetId,
    evidence_class: 'measured',
    parameter: observation.unit === 'mm/h' ? 'precipitation_rate' : 'precipitation_accumulation',
    value_state: quantified ? 'quantified' : 'unknown',
    ...(quantified
      ? { value: value.value, raw_value: String(value.raw), unit: observation.unit }
      : {}),
    ...(value.status === 'invalid' ? { raw_value: String(value.raw) } : {}),
    ...(value.status === 'undetect' ? { qualifier: 'undetect' } : {}),
    quality_status: 'unreviewed',
    measured_at: observation.interval.end,
    interval_start: observation.interval.start,
    interval_end: observation.interval.end,
    source_record_id: `${observation.asset.id}:${sample.row}:${sample.column}`,
    provenance: {
      source: observation.source,
      product: observation.product,
      asset: observation.asset,
      grid: observation.grid,
      grid_cell: { row: sample.row, column: sample.column },
      quality: observation.quality,
      status: value.status,
      ...(observation.accumulationMinutes === undefined
        ? {}
        : {
            accumulation_minutes: observation.accumulationMinutes,
          }),
    },
  };
}
