import { resolveApiOperationBindings } from '@ankhorage/api';
import type { InternalRestApiDefinition } from '@ankhorage/contracts/data';

/*** One declared database route with the identity of the operation it serves. */
interface DatabaseRoute {
  readonly apiId: string;
  readonly endpointId: string;
  readonly method: string;
  readonly operationId: string;
  readonly segments: readonly string[];
}

/** The broker's own request body limit; a route request must not buffer more before authentication. */
const BODY_LIMIT = 1_048_576;

const PARAMETER_SEGMENT = /^(?::([A-Za-z0-9_-]+)|\{([^}]+)\})$/u;

/***
 * Translate a request on a declared database REST route into the canonical broker request, so both
 * shapes pass the same authentication, authorization and request budget. Other requests are returned
 * unchanged, and a body that is not JSON or exceeds the broker limit yields the `invalid_input` response.
 */
export async function toTrustedBrokerRequestAsync(
  request: Request,
  apis: readonly InternalRestApiDefinition[],
): Promise<Request | Response> {
  const url = new URL(request.url);
  const match = matchRoute(apis, request.method, toSegments(url.pathname));
  if (match === undefined) return request;
  const body = await readJsonBodyAsync(request);
  if (body === undefined) {
    return Response.json(
      { error: { code: 'invalid_input' } },
      { status: 400, headers: { 'cache-control': 'no-store' } },
    );
  }
  const { apiId, endpointId, operationId } = match.route;
  const path = [apiId, endpointId, operationId].map(encodeURIComponent).join('/');
  const authorization = request.headers.get('authorization');
  return new Request(new URL(`/api/runtime/external/${path}`, url), {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(authorization === null ? {} : { authorization }),
    },
    body: JSON.stringify({
      input: { params: match.params, query: toQuery(url.searchParams), ...body },
    }),
  });
}

/*** Find the declared route for a method and path; a literal segment wins over a parameter. */
function matchRoute(
  apis: readonly InternalRestApiDefinition[],
  method: string,
  segments: readonly string[],
): Readonly<{ params: Readonly<Record<string, string>>; route: DatabaseRoute }> | undefined {
  const matches = toRoutes(apis).flatMap((route) => {
    const params = route.method === method ? matchSegments(route.segments, segments) : undefined;
    return params === undefined ? [] : [{ params, route }];
  });
  return matches.sort(
    (left, right) => Object.keys(left.params).length - Object.keys(right.params).length,
  )[0];
}

/*** List the routes exactly as the published API runtime resolves them. */
function toRoutes(apis: readonly InternalRestApiDefinition[]): readonly DatabaseRoute[] {
  return apis.flatMap((definition) =>
    resolveApiOperationBindings(definition).map((binding) => ({
      apiId: definition.id,
      endpointId: binding.endpoint.id,
      method: binding.method,
      operationId: binding.operationId,
      segments: toSegments(binding.path),
    })),
  );
}

/*** Ignore empty segments so that a declared trailing slash addresses the same route. */
function toSegments(path: string): readonly string[] {
  return path.split('/').filter((segment) => segment.length > 0);
}

/*** Bind the route parameters of a path, or report that the path does not address the route. */
function matchSegments(
  template: readonly string[],
  segments: readonly string[],
): Readonly<Record<string, string>> | undefined {
  if (template.length !== segments.length) return undefined;
  const entries = template.map((expected, index) => {
    const actual = segments.at(index) ?? '';
    const parameter = PARAMETER_SEGMENT.exec(expected);
    const name = parameter?.[1] ?? parameter?.[2];
    if (name === undefined) return expected === actual ? [] : undefined;
    const value = decodeSegment(actual);
    return value === undefined ? undefined : [[name, value] as const];
  });
  return entries.every((entry) => entry !== undefined)
    ? Object.fromEntries(entries.flat())
    : undefined;
}

/*** Decode one path segment; a malformed escape addresses nothing. */
function decodeSegment(segment: string): string | undefined {
  try {
    return decodeURIComponent(segment);
  } catch {
    return undefined;
  }
}

/*** Keep a repeated query parameter as a list. */
function toQuery(search: URLSearchParams): Readonly<Record<string, readonly string[] | string>> {
  return Object.fromEntries(
    [...new Set(search.keys())].map((key) => {
      const values = search.getAll(key);
      return [key, values.length === 1 ? (values[0] ?? '') : values];
    }),
  );
}

/*** Read the optional JSON body; undefined reports a body that is too large or not JSON. */
async function readJsonBodyAsync(
  request: Request,
): Promise<Readonly<{ body?: unknown }> | undefined> {
  const source = await readBoundedTextAsync(request);
  if (source === undefined) return undefined;
  if (source === '') return {};
  try {
    return { body: JSON.parse(source) as unknown };
  } catch {
    return undefined;
  }
}

/*** Count actual streamed bytes, independently of the caller-controlled Content-Length. */
async function readBoundedTextAsync(request: Request): Promise<string | undefined> {
  if (request.body === null) return '';
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  const chunks: string[] = [];
  // Stream consumption owns the mutable byte counter and buffer.
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) return [...chunks, decoder.decode()].join('');
      size += chunk.value.byteLength;
      if (size > BODY_LIMIT) {
        await reader.cancel();
        return undefined;
      }
      chunks.push(decoder.decode(chunk.value, { stream: true }));
    }
  } finally {
    reader.releaseLock();
  }
}
