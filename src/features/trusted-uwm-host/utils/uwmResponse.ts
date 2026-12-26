import type { ApiResponse } from '@ankhorage/api';

/*** Create one stable error response without echoing untrusted input. */
export function uwmResponse(status: number, code: string): ApiResponse {
  return {
    status,
    headers: { 'content-type': 'application/json' },
    body: { error: { code } },
  };
}
