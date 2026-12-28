import { isRecord } from '@ankhorage/utility/object';

import type { UwmRadarRequest } from '../../../types/uwm.js';

const MAX_WINDOW_MS = 24 * 60 * 60 * 1000;

/*** Validate a bounded UTC radar request before discovery or persistence. */
export function readUwmRadarRequest(value: unknown): undefined | UwmRadarRequest {
  if (!isRecord(value)) return undefined;
  const { locationId, timeStart, timeEnd, product } = value;
  if (
    typeof locationId !== 'string' ||
    !/^[\da-f-]{36}$/i.test(locationId) ||
    typeof timeStart !== 'string' ||
    typeof timeEnd !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(timeStart) ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(timeEnd) ||
    !Number.isFinite(Date.parse(timeStart)) ||
    !Number.isFinite(Date.parse(timeEnd)) ||
    Date.parse(timeEnd) <= Date.parse(timeStart) ||
    Date.parse(timeEnd) - Date.parse(timeStart) > MAX_WINDOW_MS ||
    (product !== 'precip' && product !== 'combiprecip')
  )
    return undefined;
  return { locationId, timeStart, timeEnd, product };
}
