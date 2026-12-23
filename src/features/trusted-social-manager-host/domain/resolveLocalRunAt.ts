import type { SocialManagerLocalSchedule } from '../../../types/socialManagerPublication.js';

type LocalRunAtResult =
  | Readonly<{
      code:
        | 'ambiguous_local_time'
        | 'invalid_local_time'
        | 'invalid_time_zone'
        | 'nonexistent_local_time'
        | 'past_local_time';
    }>
  | Readonly<{ runAt: string }>;

// Wider than any UTC offset, so both sides of a nearby offset transition are sampled.
const offsetSampleDistance = 36 * 60 * 60 * 1000;

/*** Resolve a civil date and time in an IANA time zone to exactly one future canonical UTC instant. */
export function resolveLocalRunAt(local: SocialManagerLocalSchedule, now: Date): LocalRunAtResult {
  const wallTime = `${local.localDate}T${local.localTime}`;
  const wallInstant = readWallInstant(wallTime);
  if (wallInstant === undefined) return { code: 'invalid_local_time' };
  const format = createWallTimeFormat(local.timeZone);
  if (!format) return { code: 'invalid_time_zone' };
  const offsets = [-offsetSampleDistance, 0, offsetSampleDistance].map((distance) => {
    const sample = wallInstant + distance;
    return Date.parse(`${formatWallTime(format, sample)}Z`) - sample;
  });
  const instants = [...new Set(offsets.map((offset) => wallInstant - offset))].filter(
    (instant) => formatWallTime(format, instant) === `${wallTime}:00`,
  );
  const [instant] = instants;
  if (instant === undefined) return { code: 'nonexistent_local_time' };
  if (instants.length > 1) return { code: 'ambiguous_local_time' };
  if (instant <= now.getTime()) return { code: 'past_local_time' };
  return { runAt: new Date(instant).toISOString() };
}

/*** Read a strict `YYYY-MM-DDTHH:mm` wall time as if it were UTC, rejecting impossible calendar values. */
function readWallInstant(wallTime: string): number | undefined {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u.test(wallTime)) return undefined;
  const instant = Date.parse(`${wallTime}:00.000Z`);
  return Number.isFinite(instant) && new Date(instant).toISOString().startsWith(wallTime)
    ? instant
    : undefined;
}

/*** Create a wall-clock formatter for a named time zone, rejecting fixed offsets and unknown names. */
function createWallTimeFormat(timeZone: string): Intl.DateTimeFormat | undefined {
  if (!/^[A-Za-z]/u.test(timeZone)) return undefined;
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return undefined;
  }
}

/*** Format an instant as the `YYYY-MM-DDTHH:mm:ss` wall time observed in the formatter's time zone. */
function formatWallTime(format: Intl.DateTimeFormat, instant: number): string {
  const parts = Object.fromEntries(
    format.formatToParts(instant).map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
}
