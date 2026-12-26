/***
 * Respond to only the Instagram shapes exercised by the published Professional adapter. Insights are
 * deterministic local-fixture data; every other read reports a finished container and every write
 * returns a local resource identifier.
 */
export function respondToLocalInstagramRequestAsync(
  request: Readonly<{ method: string; path: string; query?: Readonly<Record<string, string>> }>,
) {
  if (request.method === 'GET' && request.path.endsWith('/insights'))
    return Promise.resolve({
      status: 200,
      body: { data: readLocalFixtureInsights(request.path, request.query?.metric) },
    });
  return Promise.resolve(
    request.method === 'GET'
      ? { status: 200, body: { status_code: 'FINISHED' } }
      : { status: 200, body: { id: `instagram:${request.path.replaceAll('/', ':')}` } },
  );
}

/***
 * Return local-fixture insight entries for the local account and its locally published media only.
 * Account totals use `total_value`; media lifetime totals use a single `values` entry. Other objects
 * and metric names receive no value.
 */
function readLocalFixtureInsights(path: string, requested: string | undefined) {
  const source = decodeURIComponent(path.slice(1, -'/insights'.length));
  const names = requested?.split(',') ?? [];
  if (source === 'local-account')
    return names.flatMap((name) => {
      const value = localFixtureAccountInsights.get(name);
      return value === undefined ? [] : [{ name, total_value: { value } }];
    });
  if (source !== 'instagram::local-account:media_publish') return [];
  return names.flatMap((name) => {
    const value = localFixtureMediaInsights.get(name);
    return value === undefined ? [] : [{ name, values: [{ value }] }];
  });
}

const localFixtureAccountInsights = new Map([
  ['accounts_engaged', 18],
  ['comments', 6],
  ['likes', 34],
  ['reach', 150],
  ['replies', 2],
  ['saves', 5],
  ['shares', 4],
  ['total_interactions', 51],
  ['views', 240],
]);
const localFixtureMediaInsights = new Map([
  ['comments', 3],
  ['follows', 1],
  ['ig_reels_avg_watch_time', 4200],
  ['ig_reels_video_view_total_time', 336000],
  ['likes', 21],
  ['profile_visits', 7],
  ['reach', 80],
  ['saved', 4],
  ['shares', 2],
  ['total_interactions', 30],
  ['views', 110],
]);
