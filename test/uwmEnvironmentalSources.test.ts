import type { ApiRequest } from '@ankhorage/api';
import { mapBafuNawaTrendMeasurement } from '@ankhorage/data-sources';
import { describe, expect, test } from 'bun:test';

import { createUwmEnvironmentalSourceOperations } from '../src/features/trusted-uwm-host/composition/createUwmEnvironmentalSourceOperations.js';
import { createUwmNawaRecordOperation } from '../src/features/trusted-uwm-host/composition/createUwmNawaRecordOperation.js';
import type { UwmCaller } from '../src/types/uwm.js';
import type { UwmHostContext } from '../src/types/uwmHost.js';

const caller: UwmCaller = {
  actorId: 'actor',
  environmentId: 'test',
  projectId: 'project',
  roles: ['sources'],
  tenantId: 'tenant',
};

describe('trusted UWM environmental source retrieval', () => {
  test('maps a BAFU historical zero with its provider time and validation state', async () => {
    const handlers = createUwmEnvironmentalSourceOperations({
      fetch: async () => ({
        status: 200,
        text: async () =>
          JSON.stringify({
            data: {
              water: {
                observations: {
                  data_10min_mean: [
                    {
                      station: { no: '2009' },
                      parameterName: 'Q',
                      unitSymbol: 'm3/s',
                      timestamp: '2026-12-28T12:00:00Z',
                      value: 0,
                      releaseState: '2',
                    },
                  ],
                },
              },
            },
          }),
      }),
    });
    const result = await send(handlers, {
      source: 'bafu-hydrology',
      operation: 'data_10min_mean',
      values: { stationNo: '2009', from: '2026-12-28T00:00:00Z', to: '2026-12-29T00:00:00Z' },
    });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      data: {
        results: [
          {
            kind: 'measurement-results',
            data: {
              observations: [
                {
                  stationNo: '2009',
                  parameter: 'Q',
                  value: 0,
                  valueState: 'measured',
                  validationStatus: 'validated',
                  timestamp: '2026-12-28T12:00:00Z',
                },
              ],
            },
          },
        ],
      },
    });
  });

  test('uses Eawag CKAN discovery and classifies its resources as metadata', async () => {
    const urls: string[] = [];
    const handlers = createUwmEnvironmentalSourceOperations({
      fetch: async (url) => {
        urls.push(url);
        return {
          status: 200,
          text: async () =>
            JSON.stringify({
              success: true,
              result: {
                id: 'dataset-1',
                name: 'uwo',
                title: 'UWO',
                resources: [
                  { id: 'file', name: 'data_UWO_2019.sqlite', url: 'https://example.test/file' },
                  { id: 'paper', name: 'case-study.pdf', url: 'https://example.test/paper' },
                ],
              },
            }),
        };
      },
    });
    const result = await send(handlers, {
      source: 'eawag-eric',
      operation: 'package.show',
      values: { id: 'uwo' },
    });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      data: {
        results: [
          {
            kind: 'dataset-metadata',
            data: [
              {
                dataset: {
                  resources: [{ kind: 'field-observation-slice' }, { kind: 'research-document' }],
                },
              },
            ],
          },
        ],
      },
    });
    expect(urls).toEqual(['https://opendata.eawag.ch/api/3/action/package_show?id=uwo']);
  });

  test('reports a CKAN search page as partial when the provider reports more matches', async () => {
    const handlers = createUwmEnvironmentalSourceOperations({
      fetch: async () => ({
        status: 200,
        text: async () =>
          JSON.stringify({
            success: true,
            result: { count: 2, results: [{ id: 'a', name: 'a', title: 'A' }] },
          }),
      }),
    });
    const result = await send(handlers, {
      source: 'eawag-eric',
      operation: 'package.search',
      values: { q: 'water' },
    });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      data: { results: [{ kind: 'dataset-metadata', status: 'partial', totalCount: 2 }] },
    });
  });

  test('reads a STAC-discovered SwissMetNet CSV with a byte limit and exact UTC bounds', async () => {
    const urls: string[] = [];
    const bounds: number[] = [];
    const assetId = 'ogd-smn_ber_t_now.csv';
    const handlers = createUwmEnvironmentalSourceOperations({
      fetch: async (url) => {
        urls.push(url);
        if (url.endsWith('.csv'))
          return {
            status: 200,
            arrayBuffer: async (maxBytes) => {
              bounds.push(maxBytes);
              return new TextEncoder().encode(
                ['station_abbr;reference_timestamp;tre200s0', 'BER;26.12.2026 00:00;0'].join(
                  '\r\n',
                ),
              ).buffer;
            },
          };
        return {
          status: 200,
          text: async () =>
            JSON.stringify({
              type: 'Feature',
              id: 'ber',
              collection: 'ch.meteoschweiz.ogd-smn',
              geometry: { type: 'Point', coordinates: [7.46, 46.99] },
              assets: {
                [assetId]: {
                  href: `https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn/ber/${assetId}`,
                },
              },
            }),
        };
      },
    });
    const result = await send(handlers, {
      source: 'meteoswiss-stac',
      operation: 'smn-readings',
      values: {
        stationId: 'ber',
        assetId,
        from: '2026-12-26T00:00:00Z',
        to: '2026-12-27T00:00:00Z',
      },
    });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      data: {
        results: [
          {
            kind: 'measurement-results',
            data: {
              readings: [
                {
                  referenceTime: '2026-12-26T00:00:00.000Z',
                  values: [{ status: 'measured', value: 0 }],
                },
              ],
            },
          },
        ],
      },
    });
    expect(bounds).toEqual([8 * 1024 * 1024]);
    expect(urls).toEqual([
      'https://data.geo.admin.ch/api/stac/v1/collections/ch.meteoschweiz.ogd-smn/items/ber',
      `https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn/ber/${assetId}`,
    ]);
  });

  test('rejects unbounded selections before the provider transport runs', async () => {
    const urls: string[] = [];
    const handlers = createUwmEnvironmentalSourceOperations({
      fetch: async (url) => {
        urls.push(url);
        return { status: 500 };
      },
    });
    const result = await send(handlers, {
      source: 'opendata-swiss',
      operation: 'package.search',
      values: { q: 'water', rows: 500, start: 0 },
    });
    expect(result.status).toBe(400);
    expect(urls).toEqual([]);
  });

  test('keeps a Datalakes model value separate from measured observations', async () => {
    const urls: string[] = [];
    const handlers = createUwmEnvironmentalSourceOperations({
      fetch: async (url) => {
        urls.push(url);
        const body = url.endsWith('/datasets/1401')
          ? { id: 1401, title: 'Model run', origin: 'model' }
          : url.endsWith('/datasetparameters/1401')
            ? [{ id: 2, datasets_id: 1401, axis: 'y', parseparameter: 'temperature', unit: 'degC' }]
            : { time: '2026-12-28T12:00:00Z', value: 2.5 };
        return { status: 200, text: async () => JSON.stringify(body) };
      },
    });
    const result = await send(handlers, {
      source: 'datalakes',
      operation: 'value.get-latest',
      values: { dataset_id: 1401, axis: 'y' },
    });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      data: {
        results: [{ kind: 'modelled-value', data: { value: { status: 'available', value: 2.5 } } }],
      },
    });
    expect(urls).toEqual([
      'https://api.datalakes-eawag.ch/datasets/1401',
      'https://api.datalakes-eawag.ch/datasetparameters/1401',
      'https://api.datalakes-eawag.ch/data/1401/y',
    ]);
  });

  test('reads only a bounded recent Datalakes JSON file and keeps its series kind', async () => {
    const urls: string[] = [];
    const bounds: number[] = [];
    const handlers = createUwmEnvironmentalSourceOperations({
      fetch: async (url) => {
        urls.push(url);
        if (url.endsWith('/download/7')) {
          return {
            status: 200,
            arrayBuffer: async (maxBytes) => {
              bounds.push(maxBytes);
              return new TextEncoder().encode(
                JSON.stringify({
                  dataset: { id: 1401, file_id: 7, start: '2026-12-28T12:00:00Z' },
                  parameters: {
                    x: { is_time: true, name: 'Time' },
                    y: { name: 'Temperature', unit: 'degC' },
                  },
                  data: { x: [1_798_281_000], y: [0] },
                }),
              ).buffer;
            },
          };
        }
        const body = url.endsWith('/datasets/1401')
          ? { id: 1401, title: 'Measurements', origin: 'measurement' }
          : { id: 7, datasets_id: 1401, filetype: 'json' };
        return { status: 200, text: async () => JSON.stringify(body) };
      },
    });
    const result = await send(handlers, {
      source: 'datalakes',
      operation: 'file.get-recent-json',
      values: { dataset_id: 1401 },
    });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      data: {
        results: [{ kind: 'dataset-series', data: { dataset: { dataKind: 'observation' } } }],
      },
    });
    expect(bounds).toEqual([8 * 1024 * 1024]);
    expect(urls).toEqual([
      'https://api.datalakes-eawag.ch/datasets/1401',
      'https://api.datalakes-eawag.ch/files/recent/1401',
      'https://api.datalakes-eawag.ch/download/7',
    ]);
  });

  test('reconciles a NAWA measured row with its exact raw value and portable identities', async () => {
    const row = mapBafuNawaTrendMeasurement({
      determinationLimit: '0.01',
      deviceMethod: 'method',
      laboratory: 'lab',
      measuredParameter: 'p',
      measuredValue: '1.2500',
      measuredValueRemark: null,
      measurementUncertainty: null,
      measurementUncertaintyAbsoluteRelative: null,
      naquaSamplingDate: null,
      naquaSamplingTime: null,
      nawaDetectionLimit: null,
      nawaSamplingDurationHours: null,
      nawaSamplingEndTs: '2026-12-28T12:00:00Z',
      nawaSamplingStartTs: null,
      samplingLocation: null,
      samplingType: null,
      stationId: 'station-1',
      stationName: 'Station 1',
      surveyFieldLab: null,
      unit: 'mg/l',
    });
    const calls: Array<{ operationId: string; body: unknown }> = [];
    const context: UwmHostContext = {
      fieldsOf: () => [],
      hasOperation: () => true,
      isGranted: () => true,
      listOperationsWithField: () => [],
      invokeAsync: async (_caller, request) => {
        calls.push({ operationId: request.operationId, body: request.body });
        return request.operationId === 'projects.uwm.sources.retrieve'
          ? {
              status: 200,
              headers: {},
              body: { data: { results: [{ kind: 'measurement-results', data: [row] }] } },
            }
          : { status: 201, headers: {}, body: { data: { outcomes: [] } } };
      },
    };
    const result = await send(
      createUwmNawaRecordOperation(context),
      {
        source: 'bafu-nawa-trend',
        operation: 'measurements.list',
        values: {
          stationId: 'station-1',
          from: '2026-12-28T00:00:00Z',
          to: '2026-12-29T00:00:00Z',
        },
      },
      'projects.uwm.nawa-trend.record',
    );
    expect(result.status).toBe(201);
    expect(calls.map((call) => call.operationId)).toEqual([
      'projects.uwm.sources.retrieve',
      'projects.uwm.scientific-metadata.import',
    ]);
    expect(calls[1]?.body).toMatchObject({
      records: [
        { resource: 'source_dataset', identity: { fields: { provider: 'bafu-nawa-trend' } } },
        { resource: 'location', identity: { fields: { source_id: 'bafu-nawa-trend:station-1' } } },
        {
          resource: 'environmental_observation',
          record: {
            evidence_class: 'measured',
            value_state: 'quantified',
            value: 1.25,
            raw_value: '1.2500',
            unit: 'mg/l',
            quality_status: 'unreviewed',
          },
        },
      ],
    });
  });
});

/*** Invoke the unit boundary with only the request data used by this operation. */
async function send(
  handlers: ReturnType<typeof createUwmEnvironmentalSourceOperations>,
  body: unknown,
  operationId = 'projects.uwm.sources.retrieve',
) {
  const request: ApiRequest = {
    operationId,
    method: 'POST',
    headers: {},
    params: {},
    query: {},
    body,
  };
  const handler = handlers[request.operationId];
  if (!handler) throw new Error('Missing environmental source handler');
  return handler(request, caller);
}
