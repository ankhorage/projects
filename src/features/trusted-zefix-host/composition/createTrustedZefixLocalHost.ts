import {
  createTrustedZefixWorkerEntry,
  type CreateTrustedZefixWorkerEntryInput,
  type TrustedZefixWorkerEntry,
} from './createTrustedZefixWorkerEntry.js';
import { toTrustedBrokerRequestAsync } from './toTrustedBrokerRequestAsync.js';

const ALLOWED_METHODS = 'GET, POST, PUT, PATCH, DELETE';
const ALLOWED_HEADERS = 'authorization, content-type';

/***
 * Compose the trusted host of a self-hosted target, for example local development or Minikube.
 *
 * It serves the operations of the Worker entry with the same bindings, and additionally the declared
 * database REST routes. A browser on another origin must be named exactly in
 * `ANKH_HOST_ALLOWED_ORIGINS`.
 */
export function createTrustedZefixLocalHost(
  input: CreateTrustedZefixWorkerEntryInput,
): TrustedZefixWorkerEntry {
  const entry = createTrustedZefixWorkerEntry(input);
  const apis = input.database?.apis ?? [];
  return {
    fetch: async (request, env) => {
      const origin = readAllowedOrigin(request, env.ANKH_HOST_ALLOWED_ORIGINS);
      if (request.method === 'OPTIONS') return preflight(origin);
      const translated = await toTrustedBrokerRequestAsync(request, apis);
      const response =
        translated instanceof Response ? translated : await entry.fetch(translated, env);
      return withOrigin(response, origin);
    },
  };
}

/*** Return the request origin only when the server-side list names it exactly. */
function readAllowedOrigin(request: Request, allowed: string | undefined): string | undefined {
  const origin = request.headers.get('origin');
  const origins = (allowed ?? '').split(/[\s,]+/u).filter((value) => value.length > 0);
  return origin !== null && origins.includes(origin) ? origin : undefined;
}

/*** Answer a CORS preflight without executing anything. */
function preflight(origin: string | undefined): Response {
  return origin === undefined
    ? new Response(null, { status: 403 })
    : withOrigin(
        new Response(null, {
          status: 204,
          headers: {
            'access-control-allow-headers': ALLOWED_HEADERS,
            'access-control-allow-methods': ALLOWED_METHODS,
          },
        }),
        origin,
      );
}

/*** Expose a response to the allowed browser origin only. */
function withOrigin(response: Response, origin: string | undefined): Response {
  if (origin === undefined) return response;
  const headers = new Headers(response.headers);
  headers.set('access-control-allow-origin', origin);
  headers.append('vary', 'Origin');
  return new Response(response.body, { status: response.status, headers });
}
