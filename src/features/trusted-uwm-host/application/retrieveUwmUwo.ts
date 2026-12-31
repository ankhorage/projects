import { readUwoFieldObservations } from '@ankhorage/data-sources/server';

import type { CreateTrustedUwmHostInput } from '../../../types/uwm.js';
import type { UwmEnvironmentalSelection } from '../../../types/uwmEnvironmental.js';
import { uwmResponse } from '../utils/uwmResponse.js';

type Provider = NonNullable<CreateTrustedUwmHostInput['environmental']>;

/*** Read only a host-bound local UWO resource with a bounded site and time selection. */
export function retrieveUwmUwo(provider: Provider, selection: UwmEnvironmentalSelection) {
  const values = readUwoValues(selection.values);
  if (!values) return uwmResponse(400, 'invalid_source_selection');
  const { resourceId, site, start, end, limit } = values;
  const resource = Object.entries(provider.uwoResources ?? {}).find(
    ([id]) => id === resourceId,
  )?.[1];
  if (!resource) return uwmResponse(404, 'source_resource_unavailable');
  try {
    const observations = readUwoFieldObservations({
      databasePath: resource.databasePath,
      site,
      start,
      end,
      limit,
    });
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
              data: {
                resourceId,
                datasetId: resource.datasetId,
                datasetName: resource.datasetName,
                license: resource.license,
                attribution: resource.attribution,
                url: resource.url,
                observations,
              },
            },
          ],
        },
      },
    };
  } catch {
    return uwmResponse(503, 'source_resource_unavailable');
  }
}

/*** Accept only the documented selection fields and a small positive page size. */
function readUwoValues(values: UwmEnvironmentalSelection['values']) {
  const { resourceId, site, start, end, limit } = values;
  if (
    Object.keys(values).some(
      (key) => !['end', 'limit', 'resourceId', 'site', 'start'].includes(key),
    ) ||
    typeof resourceId !== 'string' ||
    typeof site !== 'string' ||
    !site.trim() ||
    typeof start !== 'string' ||
    typeof end !== 'string' ||
    typeof limit !== 'number' ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 198 ||
    !validUwoTime(start, end)
  )
    return undefined;
  return { resourceId, site, start, end, limit };
}

/*** Require canonical UTC seconds in an ordered selection interval. */
function validUwoTime(start: string, end: string) {
  return (
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(start) &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(end) &&
    start <= end
  );
}
