import { createHash } from 'node:crypto';

import { UWM_SCIENTIFIC_EXCHANGE_PROFILE } from '@ankhorage/templates';
import { isRecord } from '@ankhorage/utility/object';

import type { UwmRecord } from '../../../types/uwm.js';
import type {
  UwmEnvironmentalRecordRows,
  UwmSourceRecordEntry,
} from '../../../types/uwmEnvironmental.js';
import type { UwmHostContext, UwmHostHandlers } from '../../../types/uwmHost.js';
import { retrieveUwmSourceForRecordAsync } from '../application/retrieveUwmSourceForRecordAsync.js';
import { UWM_HOST_OPERATIONS } from '../constants/uwmOperations.js';
import { uwmResponse } from '../utils/uwmResponse.js';

import { readUwmBafuRecordRows } from './readUwmBafuRecordRows.js';
import { readUwmDatalakesRecordRows } from './readUwmDatalakesRecordRows.js';
import { readUwmSmnRecordRows } from './readUwmSmnRecordRows.js';
import { readUwmUwoRecordRows } from './readUwmUwoRecordRows.js';

const MAXIMUM_OBSERVATIONS = 198;

/*** Re-fetch a caller-selected provider window and explicitly reconcile confirmed observations. */
export function createUwmEnvironmentalRecordOperation(context: UwmHostContext): UwmHostHandlers {
  return {
    [UWM_HOST_OPERATIONS.environmentalRecord.id]: async (request, caller) => {
      if (!isRecord(request.body) || !supportedSelection(request.body))
        return uwmResponse(400, 'invalid_source_record_selection');
      const retrieved = await retrieveUwmSourceForRecordAsync(context, caller, request.body);
      if (retrieved.status !== 200) return retrieved;
      const result = readResult(retrieved.body);
      if (!result) return uwmResponse(502, 'source_response_unsupported');
      const rows = readRows(request.body, result);
      if (!rows) return uwmResponse(422, 'source_record_unconfirmed');
      const identities = rows.observations.map(({ coordinates }) => JSON.stringify(coordinates));
      if (new Set(identities).size !== identities.length)
        return uwmResponse(422, 'source_record_unconfirmed');
      if (rows.observations.length === 0)
        return { status: 200, body: { data: { recorded: 0, status: 'missing' } } };
      if (rows.observations.length > MAXIMUM_OBSERVATIONS)
        return uwmResponse(422, 'source_selection_too_large');
      return context.invokeAsync(caller, {
        operationId: UWM_HOST_OPERATIONS.metadataImport.id,
        body: {
          profile: {
            profile: UWM_SCIENTIFIC_EXCHANGE_PROFILE.id,
            version: UWM_SCIENTIFIC_EXCHANGE_PROFILE.version,
          },
          records: createEntries(rows),
        },
      });
    },
  };
}

/*** Limit recording to the three supported, bounded retrieval operations. */
function supportedSelection(body: UwmRecord) {
  return (
    isRecord(body.values) &&
    ((body.source === 'bafu-hydrology' &&
      ['data_10min_mean', 'live'].includes(String(body.operation))) ||
      (body.source === 'meteoswiss-stac' && body.operation === 'smn-readings') ||
      (body.source === 'datalakes' && body.operation === 'file.get-recent-json') ||
      (body.source === 'eawag-uwo' && body.operation === 'field-observations'))
  );
}

/*** Accept exactly one classified provider result from the trusted retrieval path. */
function readResult(body: unknown): undefined | UwmRecord {
  if (!isRecord(body) || !isRecord(body.data) || !Array.isArray(body.data.results))
    return undefined;
  const [result] = body.data.results as unknown[];
  return body.data.results.length === 1 && isRecord(result) && isRecord(result.data)
    ? result
    : undefined;
}

/*** Read only the provider projection selected for explicit recording. */
function readRows(selection: UwmRecord, result: UwmRecord) {
  if (selection.source === 'bafu-hydrology') return readUwmBafuRecordRows(selection, result);
  if (selection.source === 'meteoswiss-stac') return readUwmSmnRecordRows(selection, result);
  if (selection.source === 'datalakes') return readUwmDatalakesRecordRows(selection, result);
  if (selection.source === 'eawag-uwo') return readUwmUwoRecordRows(selection, result);
  return undefined;
}

/*** Resolve stable local keys from source coordinates without claiming provider record IDs. */
function createEntries(rows: UwmEnvironmentalRecordRows): readonly UwmSourceRecordEntry[] {
  const { source, site } = rows;
  const datasetId = rows.datasetId ?? source;
  const siteId = rows.datasetId ? `${source}:${datasetId}:${site}` : `${source}:${site}`;
  return [
    {
      resource: 'source_dataset',
      identity: { fields: { provider: source, source_id: datasetId } },
      record: {
        provider: source,
        source_id: datasetId,
        name: rows.sourceName,
        ...rows.sourceMetadata,
      },
    },
    {
      resource: 'location',
      identity: { fields: { source_id: siteId } },
      record: { source_id: siteId, name: site, kind: 'sampling_point', ...rows.siteMetadata },
    },
    ...rows.observations.map(({ coordinates, record }): UwmSourceRecordEntry => {
      const id = createHash('sha256').update(JSON.stringify(coordinates)).digest('hex');
      return {
        resource: 'environmental_observation',
        identity: { fields: { source_record_id: id } },
        record: { ...record, source_record_id: id },
        relationships: {
          source_dataset_id: {
            resource: 'source_dataset',
            identity: { fields: { provider: source, source_id: datasetId } },
          },
          location_id: { resource: 'location', identity: { fields: { source_id: siteId } } },
        },
      };
    }),
  ];
}
