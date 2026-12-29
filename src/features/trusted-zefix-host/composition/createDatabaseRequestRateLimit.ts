import type { PersistentExternalRequestBudgetPort } from '@ankhorage/api';

/** Admissions per API within one sliding window. */
const LIMIT = 120;
const WINDOW_MS = 60_000;

/***
 * Limit the rate of declared database operations without spending the external provider budget.
 *
 * Each application, project, environment and API is admitted 120 times per sliding minute, and a
 * slot is free again once its admission leaves the window. Concurrent operations are allowed.
 * Admissions are held in memory, so a Worker enforces the limit per isolate, not globally.
 */
export function createDatabaseRequestRateLimit(
  now: () => number = Date.now,
): PersistentExternalRequestBudgetPort {
  const admissions = new Map<string, readonly number[]>();
  return {
    reserveAsync: ({ scope, operation }) => {
      const key = JSON.stringify([
        scope.appId,
        scope.projectId,
        scope.environment,
        operation.apiId,
      ]);
      const time = now();
      const recent = (admissions.get(key) ?? []).filter((admitted) => time - admitted < WINDOW_MS);
      const admitted = recent.length < LIMIT;
      admissions.set(key, admitted ? [...recent, time] : recent);
      return Promise.resolve(
        admitted
          ? { signal: new AbortController().signal, releaseAsync: () => Promise.resolve() }
          : undefined,
      );
    },
  };
}
