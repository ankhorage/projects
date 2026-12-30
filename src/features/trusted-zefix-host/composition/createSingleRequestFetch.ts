import type { EndpointTestFetch } from '@ankhorage/data-sources';

import type { TrustedZefixWorkerFetch } from './createTrustedZefixWorkerHandler.js';

/*** Allow exactly one upstream request per reservation: no second call, redirect or retry. */
export function createSingleRequestFetch(
  fetchImpl: TrustedZefixWorkerFetch,
  signal: AbortSignal | undefined,
): EndpointTestFetch {
  const state = { used: false };
  return (url, init) => {
    if (state.used) return Promise.reject(new Error('Only one upstream request is permitted.'));
    state.used = true;
    return fetchImpl(url, {
      ...init,
      redirect: 'error',
      ...(signal === undefined ? {} : { signal }),
    });
  };
}
