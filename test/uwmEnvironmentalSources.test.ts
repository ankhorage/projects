import type { ApiRequest } from '@ankhorage/api';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mapBafuNawaTrendMeasurement } from '@ankhorage/data-sources';
import { describe, expect, test } from 'bun:test';

import { createUwmEnvironmentalSourceOperations } from '../src/features/trusted-uwm-host/composition/createUwmEnvironmentalSourceOperations.js';
import { createUwmEnvironmentalRecordOperation } from '../src/features/trusted-uwm-host/composition/createUwmEnvironmentalRecordOperation.js';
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
  test('reads only a configured local UWO slice and never fetches a resource URL', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'uwm-uwo-'));
    try {
      const databasePath = join(directory, 'slice.sqlite');
      const db = new DatabaseSync(databasePath);
      db.exec(
        'CREATE TABLE site (site_id INTEGER, name TEXT); CREATE TABLE variable (variable_id INTEGER, name TEXT); CREATE TABLE source_type (source_type_id INTEGER, name TEXT); CREATE TABLE source (source_id INTEGER, source_type_id INTEGER, name TEXT); CREATE TABLE signal (site_id INTEGER, variable_id INTEGER, source_id INTEGER, timestamp TEXT, value REAL, unit TEXT)',
      );
      db.exec(
        "INSERT INTO site VALUES (1, 'River A'), (2, 'River B'); INSERT INTO variable VALUES (1, 'temperature'); INSERT INTO source_type VALUES (1, 'sensor'); INSERT INTO source VALUES (1, 1, 'probe'); INSERT INTO signal VALUES (1, 1, 1, '2020-01-01T12:00:00Z', 4.5, 'C'), (2, 1, 1, '2020-01-01T12:00:00Z', 9, 'C')",
      );
      db.close();
      const handlers = createUwmEnvironmentalSourceOperations({
        fetch: () => {
          throw new Error('unexpected network call');
        },
        uwoResources: {
          slice: { databasePath, datasetId: 'uwo-2020', datasetName: 'UWO 2020', license: 'CC BY' },
        },
      });
      const selection = {
        source: 'eawag-uwo',
        operation: 'field-observations',
        values: {
          resourceId: 'slice',
          site: 'River A',
          start: '2020-01-01T00:00:00Z',
          end: '2020-01-02T00:00:00Z',
          limit: 10,
        },
      };
      expect((await send(handlers, selection)).body).toMatchObject({
        data: {
          results: [
            {
              data: {
                datasetId: 'uwo-2020',
                observations: [
                  {
                    site: 'River A',
                    value: 4.5,
                    quality: {
                      observationFlag: { availability: 'not-exposed-by-published-sqlite-access' },
                    },
                  },
                ],
              },
            },
          ],
        },
      });
      expect(
        (
          await send(handlers, {
            ...selection,
            values: { ...selection.values, resourceId: 'other' },
          })
        ).status,
      ).toBe(404);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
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
                url.endsWith('parameters.csv')
                  ? 'parameter_shortname;parameter_description_en;parameter_unit\r\ntre200s0;Temperature;degC'
                  : 'station_abbr;reference_timestamp;tre200s0\r\nBER;26.12.2026 00:00;0',
              ).buffer;
            },
          };
        if (url.endsWith('/ch.meteoschweiz.ogd-smn'))
          return {
            status: 200,
            text: async () =>
              JSON.stringify({
                id: 'ch.meteoschweiz.ogd-smn',
                assets: {
                  'ogd-smn_parameters.csv': {
                    href: 'https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn/ogd-smn_parameters.csv',
                  },
                },
              }),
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
                  values: [{ status: 'measured', value: 0, unit: 'degC' }],
                },
              ],
            },
          },
        ],
      },
    });
    expect(bounds).toEqual([8 * 1024 * 1024, 8 * 1024 * 1024]);
    expect(urls).toEqual([
      'https://data.geo.admin.ch/api/stac/v1/collections/ch.meteoschweiz.ogd-smn/items/ber',
      'https://data.geo.admin.ch/api/stac/v1/collections/ch.meteoschweiz.ogd-smn',
      'https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn/ogd-smn_parameters.csv',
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
          : url.endsWith('/datasetparameters/1401')
            ? [
                { id: 1, datasets_id: 1401, axis: 'x', parseparameter: 'time' },
                {
                  id: 2,
                  datasets_id: 1401,
                  axis: 'y',
                  parseparameter: 'temperature',
                  unit: 'degC',
                },
              ]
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
      'https://api.datalakes-eawag.ch/datasetparameters/1401',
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

describe('trusted UWM environmental recording', () => {
  test('reconciles UWO provenance only after explicit recording', async () => {
    const { context, calls } = recordContext({
      kind: 'measurement-results',
      data: {
        resourceId: 'slice',
        datasetId: 'uwo-2020',
        datasetName: 'UWO 2020',
        license: 'CC BY',
        observations: [
          {
            site: 'River A',
            source: { id: 'probe', sensorType: 'sensor' },
            variable: 'temperature',
            timestamp: '2020-01-01T12:00:00Z',
            value: 4.5,
            unit: 'C',
            quality: {
              observationFlag: { availability: 'not-exposed-by-published-sqlite-access' },
            },
          },
        ],
      },
    });
    const result = await send(
      createUwmEnvironmentalRecordOperation(context),
      {
        source: 'eawag-uwo',
        operation: 'field-observations',
        values: {
          resourceId: 'slice',
          site: 'River A',
          start: '2020-01-01T00:00:00Z',
          end: '2020-01-02T00:00:00Z',
          limit: 10,
        },
      },
      'projects.uwm.sources.record',
    );
    expect(result.status).toBe(201);
    expect(calls.map(({ operationId }) => operationId)).toEqual([
      'projects.uwm.sources.retrieve',
      'projects.uwm.scientific-metadata.import',
    ]);
    expect(calls[1]?.body).toMatchObject({
      records: [
        { resource: 'source_dataset', record: { source_id: 'uwo-2020', license: 'CC BY' } },
        { resource: 'location', record: { source_id: 'eawag-uwo:uwo-2020:River A' } },
        {
          resource: 'environmental_observation',
          record: {
            value: 4.5,
            unit: 'C',
            provenance: {
              quality: {
                observationFlag: { availability: 'not-exposed-by-published-sqlite-access' },
              },
            },
          },
        },
      ],
    });
  });
  test('records BAFU parsed JSON values with source coordinates', async () => {
    const { context, calls } = recordContext({
      kind: 'measurement-results',
      data: {
        source: { title: 'BAFU', licence: 'open', url: 'https://example.test/bafu' },
        observations: [
          {
            stationNo: '2009',
            parameter: 'Q',
            timestamp: '2026-12-28T12:00:00Z',
            valueState: 'measured',
            value: 0,
            unit: { symbol: 'm3/s' },
            validationStatus: 'validated',
            rawValue: { representation: 'parsed-json', value: 0 },
            sourceIdentity: {
              table: 'data_10min_mean',
              stationNo: '2009',
              parameterName: 'Q',
              timestamp: '2026-12-28T12:00:00Z',
            },
          },
        ],
      },
    });
    const result = await send(
      createUwmEnvironmentalRecordOperation(context),
      {
        source: 'bafu-hydrology',
        operation: 'data_10min_mean',
        values: { stationNo: '2009', from: '2026-12-28T00:00:00Z', to: '2026-12-29T00:00:00Z' },
      },
      'projects.uwm.sources.record',
    );
    expect(result.status).toBe(201);
    expect(calls.map(({ operationId }) => operationId)).toEqual([
      'projects.uwm.sources.retrieve',
      'projects.uwm.scientific-metadata.import',
    ]);
    expect(calls[1]?.body).toMatchObject({
      records: [
        { resource: 'source_dataset', record: { provider: 'bafu-hydrology' } },
        { resource: 'location', record: { source_id: 'bafu-hydrology:2009' } },
        {
          resource: 'environmental_observation',
          record: {
            value: 0,
            raw_value: '0',
            provenance: {
              raw_value: { representation: 'parsed-json', value: 0 },
              identity_basis: 'source-coordinates',
              validation_status: 'validated',
            },
          },
        },
      ],
    });
  });

  test('records exact SwissMetNet CSV tokens and dictionary units', async () => {
    const { context, calls } = recordContext({
      kind: 'measurement-results',
      data: {
        file: { id: 'ogd-smn_ber_t_now.csv' },
        granularity: 't',
        referenceTimeMarks: 'interval-end',
        readings: [
          {
            stationAbbreviation: 'ber',
            referenceTime: '2026-12-28T12:00:00Z',
            values: [
              {
                parameterId: 'tre200s0',
                status: 'measured',
                value: 2.5,
                unit: 'degC',
                rawValue: { representation: 'csv-field', value: ' 2.50 ' },
              },
            ],
          },
        ],
      },
    });
    const result = await send(
      createUwmEnvironmentalRecordOperation(context),
      {
        source: 'meteoswiss-stac',
        operation: 'smn-readings',
        values: {
          stationId: 'ber',
          assetId: 'ogd-smn_ber_t_now.csv',
          from: '2026-12-28T00:00:00Z',
          to: '2026-12-29T00:00:00Z',
        },
      },
      'projects.uwm.sources.record',
    );
    expect(result.status).toBe(201);
    expect(calls[1]?.body).toMatchObject({
      records: [
        { resource: 'source_dataset' },
        { resource: 'location' },
        {
          resource: 'environmental_observation',
          record: {
            raw_value: ' 2.50 ',
            value: 2.5,
            unit: 'degC',
            parameter: 'tre200s0',
          },
        },
      ],
    });
  });

  test('records only complete observed Datalakes rows with source sample metadata', async () => {
    const row = {
      sampleIndex: 3,
      rawValue: 0,
      value: { status: 'available', value: 0 },
      variable: { axis: 'y', unit: 'degC', name: 'Temperature' },
      site: { source: 'dataset', latitude: 47, longitude: 8 },
      time: {
        axis: 'x',
        observedAt: '2026-12-28T12:00:00Z',
        rawValue: 1798459200,
        encoding: 'unix',
      },
      coordinates: [],
      quality: [{ rawValue: 0 }],
    };
    const resultData = {
      kind: 'dataset-series',
      data: {
        fileId: 7,
        dataset: {
          id: 1401,
          title: 'Lake',
          dataKind: 'observation',
          position: { latitude: 47, longitude: 8 },
        },
        projection: { status: 'complete', rows: [row], issues: [] },
      },
    };
    const { context, calls } = recordContext(resultData);
    const selection = {
      source: 'datalakes',
      operation: 'file.get-recent-json',
      values: { dataset_id: 1401 },
    };
    expect(
      (
        await send(
          createUwmEnvironmentalRecordOperation(context),
          selection,
          'projects.uwm.sources.record',
        )
      ).status,
    ).toBe(201);
    expect(calls[1]?.body).toMatchObject({
      records: [
        { resource: 'source_dataset' },
        { resource: 'location', record: { latitude: 47 } },
        {
          resource: 'environmental_observation',
          record: {
            value: 0,
            provenance: { file_id: 7, sample_index: 3, quality: [{ rawValue: 0 }] },
          },
        },
      ],
    });
    const model = recordContext({
      ...resultData,
      data: {
        ...resultData.data,
        dataset: { ...resultData.data.dataset, dataKind: 'model' },
      },
    });
    expect(
      (
        await send(
          createUwmEnvironmentalRecordOperation(model.context),
          selection,
          'projects.uwm.sources.record',
        )
      ).status,
    ).toBe(422);
    expect(model.calls).toHaveLength(1);
    const ambiguous = recordContext({
      ...resultData,
      data: {
        ...resultData.data,
        projection: {
          status: 'unresolved',
          rows: [row],
          issues: [{ reason: 'ambiguous-time-axis' }],
        },
      },
    });
    expect(
      (
        await send(
          createUwmEnvironmentalRecordOperation(ambiguous.context),
          selection,
          'projects.uwm.sources.record',
        )
      ).status,
    ).toBe(422);
    expect(ambiguous.calls).toHaveLength(1);
  });
});

/*** Capture the explicit read then metadata import calls at the recording boundary. */
function recordContext(result: unknown) {
  const calls: Array<{ operationId: string; body: unknown }> = [];
  const context: UwmHostContext = {
    fieldsOf: () => [],
    hasOperation: () => true,
    isGranted: () => true,
    listOperationsWithField: () => [],
    invokeAsync: async (_caller, request) => {
      calls.push({ operationId: request.operationId, body: request.body });
      return request.operationId === 'projects.uwm.sources.retrieve'
        ? { status: 200, headers: {}, body: { data: { results: [result] } } }
        : { status: 201, headers: {}, body: { data: { outcomes: [] } } };
    },
  };
  return { calls, context };
}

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
