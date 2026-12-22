import { isRecord } from '@ankhorage/utility/object';

import type { SocialManagerLocalSchedule } from '../../../types/socialManagerPublication.js';

import type { resolveLocalRunAt } from './resolveLocalRunAt.js';

type ScheduleBodyResult = Readonly<{ body: unknown }> | Readonly<{ code: string | undefined }>;

/*** Turn local schedule fields into a canonical `runAt`, passing UTC request bodies through unchanged. */
export function normalizeScheduleBody(
  body: unknown,
  resolve: (local: SocialManagerLocalSchedule) => ReturnType<typeof resolveLocalRunAt>,
): ScheduleBodyResult {
  if (!isRecord(body) || (body.localDate === undefined && body.localTime === undefined))
    return { body };
  const { localDate, localTime, timeZone, runAt } = body;
  if (
    runAt !== undefined ||
    typeof localDate !== 'string' ||
    typeof localTime !== 'string' ||
    typeof timeZone !== 'string'
  )
    return { code: undefined };
  const resolved = resolve({ localDate, localTime, timeZone });
  return 'code' in resolved ? resolved : { body: { ...body, runAt: resolved.runAt } };
}
