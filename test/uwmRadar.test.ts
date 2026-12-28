import type { ApiHandlerResponse, ApiRequest } from '@ankhorage/api';
import type {
  MeteoSwissRadarDecodeResult,
  MeteoSwissRadarGridValue,
} from '@ankhorage/data-sources';
import { describe, expect, test } from 'bun:test';

import { UWM_RADAR_CAPABILITIES } from '../src/capabilities/uwmRadar.js';
import { createUwmRadarOperations } from '../src/features/trusted-uwm-host/composition/createUwmRadarOperations.js';
import type { UwmCaller, UwmRadarProvider, UwmRecord } from '../src/types/uwm.js';
import type { UwmHostContext } from '../src/types/uwmHost.js';

const LOCATION_ID = '11111111-1111-4111-8111-111111111111';
const DATASET_ID = '22222222-2222-4222-8222-222222222222';
const ASSET_ID = 'rzc2636223000_foo.h5';
const ASSET_URL = `https://data.geo.admin.ch/ch.meteoschweiz.ogd-radar-precip/${ASSET_ID}`;
const caller: UwmCaller = {
  actorId: 'actor',
  environmentId: 'test',
  projectId: 'project',
  tenantId: 'tenant',
  roles: ['radar'],
};
const query = {
  locationId: LOCATION_ID,
  product: 'precip',
  timeStart: '2026-12-28T22:00:00Z',
  timeEnd: '2026-12-28T23:30:00Z',
};

describe('trusted UWM radar operations', () => {
  test('retrieves an official asset and preserves a measured zero without writing', async () => {
    const fixture = createFixture('zero');
    const result = await fixture.send('projects.uwm.radar.retrieve', query);
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      data: {
        observations: [
          {
            unit: 'mm/h',
            sample: { value: { status: 'zero', raw: 5, value: 0 } },
            interval: { start: '2026-12-28T22:55:00.000Z', end: '2026-12-28T23:00:00.000Z' },
          },
        ],
      },
    });
    expect(fixture.writes).toEqual([]);
    expect(fixture.urls).toEqual([
      'https://data.geo.admin.ch/api/stac/v1/collections/ch.meteoschweiz.ogd-radar-precip/items/20261228-ch',
      ASSET_URL,
    ]);
    expect(fixture.bounds).toEqual([128 * 1024 * 1024]);
  });

  test('records only with a verified source dataset and create grant', async () => {
    const fixture = createFixture('measured');
    const denied = await fixture.send(
      'projects.uwm.radar.record',
      { ...query, sourceDatasetId: DATASET_ID },
      false,
    );
    expect(denied.status).toBe(403);
    expect(fixture.writes).toEqual([]);
    const stored = await fixture.send('projects.uwm.radar.record', {
      ...query,
      sourceDatasetId: DATASET_ID,
    });
    expect(stored.status).toBe(201);
    expect(fixture.writes).toHaveLength(1);
    expect(fixture.writes[0]).toMatchObject({
      location_id: LOCATION_ID,
      source_dataset_id: DATASET_ID,
      value_state: 'quantified',
      value: 1.25,
      raw_value: '5',
      unit: 'mm/h',
      measured_at: '2026-12-28T23:00:00.000Z',
      provenance: { status: 'measured', product: 'precip', grid_cell: { row: 2, column: 3 } },
    });
  });

  test('preserves absent and invalid states without fabricating numeric values', async () => {
    for (const status of ['missing', 'undetect', 'invalid'] as const) {
      const fixture = createFixture(status);
      const result = await fixture.send('projects.uwm.radar.record', {
        ...query,
        sourceDatasetId: DATASET_ID,
      });
      expect(result.status).toBe(201);
      expect(fixture.writes[0]).not.toHaveProperty('value');
      expect(fixture.writes[0]).toMatchObject({ value_state: 'unknown', provenance: { status } });
      if (status === 'invalid') expect(fixture.writes[0]).toHaveProperty('raw_value', '5');
    }
  });

  test('rejects untrusted assets and outside-coverage locations', async () => {
    const untrusted = createFixture('measured', { assetUrl: 'https://example.invalid/radar.h5' });
    expect((await untrusted.send('projects.uwm.radar.retrieve', query)).status).toBe(502);
    expect(untrusted.bounds).toEqual([]);
    const credentialed = createFixture('measured', {
      assetUrl: `https://secret:secret@data.geo.admin.ch/ch.meteoschweiz.ogd-radar-precip/${ASSET_ID}`,
    });
    expect((await credentialed.send('projects.uwm.radar.retrieve', query)).status).toBe(502);
    expect(credentialed.bounds).toEqual([]);
    const outside = createFixture('measured', { outside: true });
    expect((await outside.send('projects.uwm.radar.retrieve', query)).body).toMatchObject({
      error: { code: 'location_outside_radar_coverage' },
    });
  });

  test('denies an inaccessible location before discovery', async () => {
    const fixture = createFixture('measured', { locationForbidden: true });
    expect((await fixture.send('projects.uwm.radar.retrieve', query)).status).toBe(403);
    expect(fixture.urls).toEqual([]);
  });

  test('refuses a dataset with a different source identity', async () => {
    const fixture = createFixture('measured', { datasetSourceId: 'another-provider' });
    const response = await fixture.send('projects.uwm.radar.record', {
      ...query,
      sourceDatasetId: DATASET_ID,
    });
    expect(response.body).toMatchObject({ error: { code: 'radar_source_dataset_mismatch' } });
    expect(fixture.urls).toEqual([]);
    expect(fixture.writes).toEqual([]);
  });

  test('rejects an oversized time window before discovery', async () => {
    const fixture = createFixture('measured');
    expect(
      (
        await fixture.send('projects.uwm.radar.retrieve', {
          ...query,
          timeEnd: '2026-12-30T23:30:00Z',
        })
      ).status,
    ).toBe(400);
    expect(fixture.urls).toEqual([]);
  });

  test('publishes radar additively beside the seven-capability baseline', () => {
    expect(UWM_RADAR_CAPABILITIES.map(({ id }) => id)).toEqual([
      'projects.uwm.radar.retrieve',
      'projects.uwm.radar.record',
    ]);
  });
});

function createFixture(
  status: 'measured' | 'zero' | 'missing' | 'undetect' | 'invalid',
  options: Readonly<{
    assetUrl?: string;
    datasetSourceId?: string;
    locationForbidden?: boolean;
    outside?: boolean;
  }> = {},
) {
  const writes: UwmRecord[] = [];
  const urls: string[] = [];
  const bounds: number[] = [];
  const context: UwmHostContext = {
    fieldsOf: () => [],
    hasOperation: () => true,
    listOperationsWithField: () => [],
    isGranted: (_caller, operation) => operation !== 'environmental_observation.create' || granted,
    invokeAsync: async (_caller, request, invokeOptions) => {
      if (request.operationId === 'location.get' && options.locationForbidden)
        return { status: 403, headers: {}, body: { error: { code: 'forbidden' } } };
      if (request.operationId === 'location.get')
        return {
          status: 200,
          headers: {},
          body: {
            data: { id: LOCATION_ID, latitude: 46.95, longitude: 7.44 },
          },
        };
      if (request.operationId === 'source_dataset.get')
        return {
          status: 200,
          headers: {},
          body: {
            data: {
              id: DATASET_ID,
              provider: 'meteoswiss',
              source_id: options.datasetSourceId ?? 'ch.meteoschweiz.ogd-radar-precip',
            },
          },
        };
      if (request.operationId === 'environmental_observation.create') {
        if (!invokeOptions?.dryRun) writes.push(request.body as UwmRecord);
        return { status: 201, headers: {}, body: { data: request.body } };
      }
      return { status: 403, headers: {}, body: { error: { code: 'forbidden' } } };
    },
  };
  const provider: UwmRadarProvider = {
    fetch: async (url) => {
      urls.push(url);
      return url.includes('/api/stac/')
        ? {
            status: 200,
            text: async () =>
              JSON.stringify({
                type: 'Feature',
                id: '20261228-ch',
                collection: 'ch.meteoschweiz.ogd-radar-precip',
                assets: { [ASSET_ID]: { href: options.assetUrl ?? ASSET_URL } },
              }),
          }
        : {
            status: 200,
            arrayBuffer: async (maxBytes) => {
              bounds.push(maxBytes);
              return new Uint8Array([1]).buffer;
            },
          };
    },
    decodeAsync: async ({ asset, selections }) => {
      if (options.outside)
        throw new RangeError('Radar grid selection is outside published coverage.');
      const value: MeteoSwissRadarGridValue =
        status === 'measured'
          ? { status, raw: 5, value: 1.25 }
          : status === 'zero'
            ? { status, raw: 5, value: 0 }
            : status === 'invalid'
              ? { status, raw: 5 }
              : status === 'missing'
                ? { status }
                : { status: 'undetect' };
      return {
        asset,
        product: 'precip',
        unit: 'mm/h',
        source: {
          provider: 'meteoswiss',
          attribution: 'Source: MeteoSwiss',
          license: 'CC-BY-4.0',
          termsUrl: 'https://www.meteoswiss.admin.ch/',
        },
        interval: { start: '2026-12-28T22:55:00.000Z', end: '2026-12-28T23:00:00.000Z' },
        grid: {
          crs: 'EPSG:2056',
          columns: 10,
          rows: 10,
          xScaleMeters: 1000,
          yScaleMeters: 1000,
          projection: 'published',
          corners: {
            lowerLeft: { latitude: 1, longitude: 1 },
            lowerRight: { latitude: 1, longitude: 2 },
            upperLeft: { latitude: 2, longitude: 1 },
            upperRight: { latitude: 2, longitude: 2 },
          },
        },
        quality: [{ name: 'quality', value: 9 }],
        samples: [
          {
            row: 2,
            column: 3,
            location: selections?.[0] as {
              latitude: number;
              longitude: number;
            },
            value,
          },
        ],
      } satisfies MeteoSwissRadarDecodeResult;
    },
  };
  let granted = true;
  return {
    writes,
    urls,
    bounds,
    send: async (operationId: string, body: unknown, grant = true): Promise<ApiHandlerResponse> => {
      granted = grant;
      const handlers = createUwmRadarOperations(context, provider);
      const request: ApiRequest = {
        operationId,
        method: 'POST',
        body,
        headers: {},
        params: {},
        query: {},
      };
      return handlers[operationId]!(request, caller);
    },
  };
}
