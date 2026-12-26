import { isRecord } from '@ankhorage/utility/object';

import type { UwmCandidateRule, UwmContextWindow } from '../../../types/uwm.js';

/*** Accept only fully stated candidate rules and context windows; nothing receives a default. */
export const readUwmEventRequest = Object.freeze({
  candidateRules(value: unknown): readonly UwmCandidateRule[] | undefined {
    const rules = isRecord(value) ? value.rules : undefined;
    return Array.isArray(rules) && rules.length > 0 && rules.every(isCandidateRule)
      ? rules
      : undefined;
  },
  contextWindow(value: unknown): undefined | UwmContextWindow {
    return isRecord(value) &&
      isDuration(value.minutesBefore) &&
      isDuration(value.minutesAfter) &&
      isText(value.basis)
      ? {
          minutesBefore: value.minutesBefore,
          minutesAfter: value.minutesAfter,
          basis: value.basis,
        }
      : undefined;
  },
});

/*** Check one rule has a threshold, unit, gap, basis and, except for overflow, a parameter. */
function isCandidateRule(value: unknown): value is UwmCandidateRule {
  return (
    isRecord(value) &&
    typeof value.above === 'number' &&
    Number.isFinite(value.above) &&
    isDuration(value.maximumGapMinutes) &&
    isText(value.unit) &&
    isText(value.basis) &&
    (value.kind === 'overflow' ||
      ((value.kind === 'rainfall' || value.kind === 'runoff') && isText(value.parameter)))
  );
}

/*** Require a finite, non-negative number of minutes. */
function isDuration(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/*** Require stated text. */
function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}
