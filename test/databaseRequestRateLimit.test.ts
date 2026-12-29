import { describe, expect, test } from 'bun:test';

import { createDatabaseRequestRateLimit } from '../src/features/trusted-zefix-host/composition/createDatabaseRequestRateLimit.js';

const SCOPE = { appId: 'notes', projectId: 'notes-project', environment: 'production' };
const reservation = (apiId: string) => ({
  scope: SCOPE,
  operation: { apiId, endpointId: 'notes', operationId: 'notes.list' },
});

describe('createDatabaseRequestRateLimit', () => {
  test('refuses a burst above the limit and admits again after the window', async () => {
    const clock = { time: 0 };
    const rateLimit = createDatabaseRequestRateLimit(() => clock.time);
    const burst = await Promise.all(
      Array.from({ length: 121 }, () => rateLimit.reserveAsync(reservation('notes'))),
    );
    expect(burst.filter((admitted) => admitted !== undefined)).toHaveLength(120);
    expect(await rateLimit.reserveAsync(reservation('other'))).toBeDefined();

    clock.time = 59_999;
    expect(await rateLimit.reserveAsync(reservation('notes'))).toBeUndefined();
    clock.time = 60_000;
    expect(await rateLimit.reserveAsync(reservation('notes'))).toBeDefined();
  });
});
