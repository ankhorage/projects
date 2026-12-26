/*** Respond to only the Facebook Graph shapes exercised by the published Pages adapter. */
export function respondToLocalFacebookRequestAsync(
  request: Readonly<{ method: string; path: string; query?: Readonly<Record<string, unknown>> }>,
) {
  if (request.method === 'GET' && request.path.endsWith('/insights'))
    return Promise.resolve({
      status: 200,
      body: { data: readLocalFacebookInsights(request.path, request.query?.metric) },
    });
  if (request.method === 'GET' && request.path === '/me/accounts')
    return Promise.resolve({
      status: 200,
      body: { data: [{ id: 'local-account', name: 'Local Page', tasks: ['CREATE_CONTENT'] }] },
    });
  return Promise.resolve({
    status: 200,
    body: { id: `facebook:${request.path.replaceAll('/', ':')}` },
  });
}

/***
 * Return deterministic Graph insight entries for the local Page and locally published posts only.
 * Other objects and metric names receive no value.
 */
function readLocalFacebookInsights(path: string, requested: unknown) {
  const values =
    path === '/local-account/insights'
      ? pageInsights
      : path.startsWith('/facebook:')
        ? postInsights
        : undefined;
  return String(requested)
    .split(',')
    .flatMap((name) => {
      const value = values?.get(name);
      return value === undefined ? [] : [{ name, values: [{ value }] }];
    });
}

const pageInsights = new Map([
  ['page_engaged_users', 12],
  ['page_impressions', 120],
]);
const postInsights = new Map([
  ['post_engaged_users', 7],
  ['post_impressions', 42],
]);
