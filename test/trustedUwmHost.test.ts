import type { ApiRequest } from '@ankhorage/api';
import type {
  DatabaseDataSourceConfig,
  InternalRestApiDefinition,
} from '@ankhorage/contracts/data';
import type { DbAdapter, DbFieldDefinition, DbFilter, DbRecord } from '@ankhorage/contracts/db';
import { projectRuntimeOperationFailureDetail } from '@ankhorage/runtime';
import { UWM_SCIENTIFIC_EXCHANGE_PROFILE } from '@ankhorage/templates';
import { parseCsv, readXlsxAsync, writeXlsxAsync } from '@ankhorage/utility/tabular';
import { describe, expect, test } from 'bun:test';

import {
  composeUwmHostApiDefinition,
  createTrustedUwmHost,
  type CreateTrustedUwmHostInput,
  type UwmCaller,
  type UwmEventRules,
  type UwmScientificMetadataImportRequest,
} from '../src/index.js';

const scope = { tenantId: 'tenant-a', projectId: 'project-a', environmentId: 'local' };
const scientist: UwmCaller = { ...scope, actorId: 'user-1', roles: ['research_team'] };
const sampleId = '11111111-1111-4111-8111-111111111111';
const hiddenSampleId = '22222222-2222-4222-8222-222222222222';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

describe('trusted Urban Water Monitor access control', () => {
  test('returns only authenticated scope and roles with declared grants', async () => {
    const fixture = createFixture({
      caller: { ...scientist, roles: ['research_team', 'unknown', 'research_team'] },
      roleGrants: {
        research_team: ['projects.uwm.context.read'],
        unknown: ['missing.operation'],
      },
    });
    expect((await fixture.send('projects.uwm.context.read')).body).toEqual({
      data: { projectId: 'project-a', environmentId: 'local', roles: ['research_team'] },
    });
    expect(fixture.calls).toEqual([]);
  });

  test('denies context without authentication, exact scope, or operation grant', async () => {
    for (const options of [
      { caller: undefined },
      { caller: { ...scientist, projectId: 'other' } },
      { caller: scientist, roleGrants: { research_team: ['sample.list'] } },
    ]) {
      const fixture = createFixture(options);
      expect((await fixture.send('projects.uwm.context.read')).status).toBe(403);
    }
  });

  test('declares exact host validation errors and preserves import failure details', () => {
    const { definition } = createDeclaration();
    const operations = composeUwmHostApiDefinition(definition).endpoints.uwm_host?.operations;
    const upload = operations?.['projects.uwm.files.upload'];
    const labImport = operations?.['projects.uwm.lab.import'];

    expect(upload?.validationError).toEqual({
      codePath: 'error.code',
      codes: ['invalid_file'],
    });
    expect(labImport?.validationError).toEqual({
      codePath: 'error.code',
      codes: ['invalid_file', 'import_rejected'],
    });

    expect(labImport?.failureDetail).toEqual({
      codePath: 'error.code',
      cases: [
        {
          status: 400,
          code: 'import_rejected',
          details: [{ name: 'rejectedRows', path: 'error.rejected_rows', type: 'integer-array' }],
        },
        {
          status: 500,
          code: 'import_incomplete',
          details: [
            { name: 'importedCount', path: 'error.imported_count', type: 'integer' },
            { name: 'failedRow', path: 'error.failed_row', type: 'integer' },
          ],
        },
      ],
    });
    expect(operations?.['projects.uwm.scientific-metadata.import']?.failureDetail).toEqual({
      codePath: 'error.code',
      cases: [409, 422, 500].map((status) => ({
        status,
        code: 'metadata_import_incomplete',
        details: [
          {
            name: 'outcomes',
            path: 'data.outcomes',
            type: 'outcome-array',
            maxItems: 200,
            statuses: [
              'created',
              'reconciled',
              'conflict',
              'unresolved',
              'incomplete',
              'unknown',
              'unattempted',
            ],
            codes: [
              'operation_unavailable',
              'identity_body_mismatch',
              'relationship_not_found',
              'not_visible',
              'ambiguous_identity',
              'identity_conflict',
              'write_unconfirmed',
              'write_rejected',
            ],
          },
        ],
      })),
    });
  });

  test('denies unknown callers, other scopes and operations without a role grant', async () => {
    for (const caller of [
      undefined,
      { ...scientist, projectId: 'project-b' },
      { ...scientist, tenantId: 'tenant-b' },
      { ...scientist, environmentId: 'other' },
      { ...scientist, actorId: ' ' },
      { ...scientist, roles: ['citizen_scientist'] },
      { ...scientist, roles: ['__proto__'] },
    ]) {
      const fixture = createFixture({ caller });
      const response = await fixture.send('lab_result.list');
      expect(response.status).toBe(403);
      expect(fixture.calls).toEqual([]);
    }
  });

  test('hides invisible records from lists, reads and updates, also when paging', async () => {
    const fixture = createFixture({});
    const list = await fixture.send('sample.list', { query: { limit: '1' } });
    expect(list.body).toEqual({ data: [{ id: sampleId, qr_code: 'S-1' }] });
    expect((await fixture.send('sample.get', { params: { id: hiddenSampleId } })).status).toBe(404);
    const update = await fixture.send('sample.update', {
      params: { id: hiddenSampleId },
      body: { qr_code: 'changed' },
    });
    expect(update.status).toBe(404);
    expect(fixture.tables.samples?.[1]?.qr_code).toBe('S-2');
  });

  test('generates id and receipt time and derives the actor from the caller', async () => {
    const fixture = createFixture({});
    const created = await fixture.send('lab_result.create', {
      body: { sample_id: sampleId, value_state: 'quantified', value: 0, recorded_by: 'spoofed' },
    });
    expect(created.status).toBe(201);
    const [stored] = fixture.tables.lab_results ?? [];
    expect(stored?.recorded_by).toBe('user-1');
    expect(String(stored?.id)).toMatch(uuid);
    expect(Number.isNaN(Date.parse(String(stored?.ingested_at)))).toBe(false);

    const spoofed = await fixture.send('lab_result.create', {
      body: { sample_id: sampleId, id: sampleId },
    });
    expect(spoofed.status).toBe(400);
  });

  test('rejects references to invisible records', async () => {
    const fixture = createFixture({});
    const response = await fixture.send('lab_result.create', {
      body: { sample_id: hiddenSampleId, value_state: 'unknown' },
    });
    expect(response.status).toBe(403);
    expect(fixture.tables.lab_results).toEqual([]);
  });

  test('publishes only an unchanged copy of an approved report', async () => {
    const fixture = createFixture({});
    const publish = (report: string, title: string) =>
      fixture.send('published_report.create', { body: { report_id: report, title } });
    expect((await publish('draft', 'Draft')).status).toBe(409);
    expect((await publish('approved', 'Rewritten')).status).toBe(409);
    expect((await publish('approved', 'Approved')).status).toBe(201);
    expect(fixture.tables.published_reports).toHaveLength(1);
  });

  test('publishes only the authoritative provenance and file snapshot of a visible dataset version', async () => {
    const fixture = createFixture({});
    const publication = {
      dataset_version_id: 'version-visible',
      provider: 'BAFU',
      license: 'CC BY 4.0',
      version: '2026-01',
      representation: 'normalized',
      file_name: 'river.csv',
      uri: 'https://data.invalid/river.csv',
      checksum: 'sha256:source',
      title: 'River data',
    };
    const publish = (body: Record<string, string>) =>
      fixture.send('published_dataset.create', { body });

    for (const field of [
      'provider',
      'license',
      'version',
      'representation',
      'file_name',
      'uri',
      'checksum',
    ] as const) {
      expect((await publish({ ...publication, [field]: `changed-${field}` })).status).toBe(409);
    }
    const { checksum: _checksum, ...withoutChecksum } = publication;
    expect((await publish(withoutChecksum)).status).toBe(409);
    expect((await publish({ ...publication, dataset_version_id: 'version-hidden' })).status).toBe(
      403,
    );
    expect((await publish(publication)).status).toBe(201);
    expect(fixture.tables.published_datasets).toEqual([expect.objectContaining(publication)]);
  });
});

describe('trusted Urban Water Monitor files and exchange', () => {
  test.each(['structured', 'upload'])(
    'exchanges and reconciles %s metadata without duplicates',
    async (input) => {
      const fixture = createFixture({});
      const importAsync = (body: unknown) =>
        fixture.send('projects.uwm.scientific-metadata.import', {
          body: input === 'upload' ? jsonUpload(body) : body,
        });
      const exchange = await fixture.send('projects.uwm.scientific-metadata.exchange', {
        query: {
          profile: 'uwm-scientific-metadata',
          version: '1.0.0',
          dataset_id: 'dataset-visible',
          site_id: 'site-visible',
          time_start: '2026-01-01T00:00:00Z',
          time_end: '2026-12-31T23:59:59Z',
        },
      });
      expect(exchange.status).toBe(200);
      const data = (
        exchange.body as {
          data: { categories: { what: readonly { resource: string }[] }; profile: unknown };
        }
      ).data;
      expect(data.profile).toMatchObject({ id: 'uwm-scientific-metadata', version: '1.0.0' });
      expect(data.categories.what).toContainEqual(
        expect.objectContaining({ resource: 'scientific_variable' }),
      );

      const body = (exchange.body as { data: { envelope: UwmScientificMetadataImportRequest } })
        .data.envelope;
      expect(body).toMatchObject({
        profile: { profile: 'uwm-scientific-metadata', version: '1.0.0' },
        records: [
          {
            resource: 'scientific_variable',
            identity: { fields: { canonical_id: 'urn:variable:temperature' } },
            record: {
              canonical_id: 'urn:variable:temperature',
              name: 'Temperature',
              domain: 'physical',
              default_unit: 'degC',
              sample_medium: 'water',
            },
          },
          {
            resource: 'variable_identifier',
            relationships: {
              variable_id: {
                resource: 'scientific_variable',
                identity: { fields: { canonical_id: 'urn:variable:temperature' } },
              },
            },
          },
        ],
      });
      fixture.tables.scientific_variables?.splice(0);
      fixture.tables.variable_identifiers?.splice(0);
      const imported = await importAsync(body);
      expect(imported).toMatchObject({
        status: 201,
        body: {
          data: {
            outcomes: [
              expect.objectContaining({ rowIndex: 0, status: 'created' }),
              expect.objectContaining({ rowIndex: 1, status: 'created' }),
            ],
          },
        },
      });
      expect(fixture.tables.variable_identifiers?.[0]?.variable_id).toBe(
        fixture.tables.scientific_variables?.[0]?.id,
      );
      const repeated = await importAsync(body);
      expect(
        (repeated.body as { data: { outcomes: readonly { status: string }[] } }).data.outcomes,
      ).toContainEqual(expect.objectContaining({ rowIndex: 0, status: 'reconciled' }));
      expect(fixture.tables.scientific_variables).toHaveLength(1);

      const [submitted] = body.records;
      if (!submitted) throw new Error('The metadata import fixture must contain one record.');
      const conflict = await importAsync({
        ...body,
        records: [{ ...submitted, record: { ...submitted.record, name: 'Changed' } }],
      });
      expect(conflict.status).toBe(409);
      expect(fixture.tables.scientific_variables).toHaveLength(1);
    },
  );

  test.each([
    { status: 409, reason: 'identity_body_mismatch', change: 'identity' },
    { status: 422, reason: 'operation_unavailable', change: 'resource' },
    { status: 500, reason: 'write_rejected', change: 'write' },
  ] as const)(
    'projects actual metadata outcomes for HTTP $status',
    async ({ status, reason, change }) => {
      const fixture = createFixture({ failMetadataInsert: change === 'write' });
      const envelope = metadataEnvelope();
      const first = envelope.records[0];
      const failed =
        change === 'identity'
          ? { ...first, identity: { fields: { canonical_id: 'mismatch' } } }
          : change === 'resource'
            ? { ...first, resource: 'unavailable' }
            : {
                ...first,
                record: { canonical_id: 'urn:variable:new', name: 'New' },
                identity: { fields: { canonical_id: 'urn:variable:new' } },
              };
      const response = await fixture.send('projects.uwm.scientific-metadata.import', {
        body: { ...envelope, records: [failed, first] },
      });
      expect(response.status).toBe(status);
      expect(response.body).toMatchObject({
        error: { code: 'metadata_import_incomplete' },
        data: {
          outcomes: [
            {
              rowIndex: 0,
              status: status === 409 ? 'conflict' : status === 422 ? 'unresolved' : 'incomplete',
              reason,
              code: reason,
            },
            { rowIndex: 1, status: 'unattempted' },
          ],
        },
      });
      const { definition } = createDeclaration();
      const operation =
        composeUwmHostApiDefinition(definition).endpoints.uwm_host?.operations[
          'projects.uwm.scientific-metadata.import'
        ];
      if (!operation) throw new Error('Metadata import operation must be declared.');
      const projected = projectRuntimeOperationFailureDetail({
        operation,
        status,
        body: response.body,
      });
      expect(projected).toEqual({
        outcomes: [
          {
            rowIndex: 0,
            status: status === 409 ? 'conflict' : status === 422 ? 'unresolved' : 'incomplete',
            code: reason,
          },
          { rowIndex: 1, status: 'unattempted' },
        ],
      });
      expect(
        projectRuntimeOperationFailureDetail({ operation, status: 400, body: response.body }),
      ).toBeUndefined();
    },
  );

  test('validates received JSON and upload bounds before any entity access', async () => {
    const envelope = metadataEnvelope();
    const upload = jsonUpload(envelope);
    for (const body of [
      { ...upload, base64: '' },
      { ...upload, base64: `${upload.base64}\n` },
      { ...upload, base64: Buffer.from([0xff]).toString('base64') },
      { ...upload, base64: Buffer.from('{').toString('base64') },
      { ...upload, base64: Buffer.alloc(10 * 1024 * 1024 + 1, 32).toString('base64') },
      { ...upload, contentType: 'text/csv' },
      { ...upload, name: 'invalid\nname.json' },
      { contentType: 'application/json', uri: 'file:///metadata.json' },
      jsonUpload(null),
      jsonUpload([]),
      jsonUpload({ ...envelope, profile: { ...envelope.profile, version: 'unsupported' } }),
      jsonUpload({ ...envelope, profile: { ...envelope.profile, profile: 'other' } }),
      jsonUpload({ ...envelope, records: Array.from({ length: 201 }, () => envelope.records[0]) }),
      jsonUpload({ ...envelope, records: [{ resource: 'scientific_variable', record: {} }] }),
      { ...envelope, ...upload, base64: Buffer.from('{}').toString('base64') },
    ]) {
      const fixture = createFixture({});
      const response = await fixture.send('projects.uwm.scientific-metadata.import', { body });
      expect(response).toMatchObject({
        status: 400,
        body: { error: { code: 'invalid_metadata_import' } },
      });
      expect(fixture.calls).toEqual([]);
      expect(fixture.uploads).toEqual([]);
    }
  });

  test('preserves caller scope and grants for uploaded metadata', async () => {
    for (const caller of [
      undefined,
      { ...scientist, projectId: 'other' },
      { ...scientist, tenantId: 'other' },
      { ...scientist, environmentId: 'other' },
      { ...scientist, roles: ['citizen_scientist'] },
    ]) {
      const fixture = createFixture({ caller });
      const response = await fixture.send('projects.uwm.scientific-metadata.import', {
        body: jsonUpload(metadataEnvelope()),
      });
      expect(response.status).toBe(403);
      expect(fixture.calls).toEqual([]);
    }
  });

  test.each(['structured', 'upload'])(
    'preserves identity and invisible relationship outcomes for %s',
    async (input) => {
      const envelope = metadataEnvelope();
      for (const [entry, reason, status] of [
        [
          { ...envelope.records[0], identity: { fields: { canonical_id: 'mismatch' } } },
          'identity_body_mismatch',
          409,
        ],
        [
          {
            ...envelope.records[0],
            relationships: {
              sample_id: { resource: 'sample', identity: { fields: { qr_code: 'S-2' } } },
            },
          },
          'relationship_not_found',
          422,
        ],
        [{ ...envelope.records[0], resource: 'unavailable' }, 'operation_unavailable', 422],
      ] as const) {
        const fixture = createFixture({});
        const body = { ...envelope, records: [entry, ...envelope.records] };
        const response = await fixture.send('projects.uwm.scientific-metadata.import', {
          body: input === 'upload' ? jsonUpload(body) : body,
        });
        expect(response).toMatchObject({
          status,
          body: {
            data: {
              outcomes: [
                expect.objectContaining({ reason }),
                expect.objectContaining({ status: 'unattempted' }),
              ],
            },
          },
        });
        expect(fixture.tables.scientific_variables).toHaveLength(1);
        expect(fixture.uploads).toEqual([]);
      }
    },
  );

  test('stores private bytes and signs them only through a visible record', async () => {
    const fixture = createFixture({});
    const upload = await fixture.send('projects.uwm.files.upload', {
      body: { contentType: 'image/png', name: 'site.png', base64: 'aGVsbG8=' },
    });
    expect(upload.status).toBe(201);
    const { uri } = (upload.body as { data: { uri: string } }).data;
    expect(uri.startsWith('uwm-file://')).toBe(true);
    expect(uri).not.toContain('http');
    expect(new TextDecoder().decode(fixture.uploads[0])).toBe('hello');

    const orphan = await fixture.send('projects.uwm.files.download', { query: { uri } });
    expect(orphan.status).toBe(404);
    await fixture.send('media.create', { body: { uri } });
    const download = await fixture.send('projects.uwm.files.download', { query: { uri } });
    expect(download.body).toEqual({ data: { url: 'https://storage.invalid/signed' } });

    const foreign = `uwm-file://${'0'.repeat(64)}/${'0'.repeat(64)}.png`;
    expect((await fixture.send('media.create', { body: { uri: foreign } })).status).toBe(403);
  });

  test('refuses public download addresses and unaccepted uploads', async () => {
    const fixture = createFixture({ access: 'public' });
    const upload = await fixture.send('projects.uwm.files.upload', {
      body: { contentType: 'image/png', base64: 'aGVsbG8=' },
    });
    const { uri } = (upload.body as { data: { uri: string } }).data;
    await fixture.send('media.create', { body: { uri } });
    expect((await fixture.send('projects.uwm.files.download', { query: { uri } })).status).toBe(
      502,
    );
    for (const body of [
      { contentType: 'text/html', base64: 'aGVsbG8=' },
      { contentType: 'image/png', base64: 'not base64' },
    ]) {
      expect((await fixture.send('projects.uwm.files.upload', { body })).status).toBe(400);
    }
  });

  test('imports CSV rows keeping zero, missing values and qualifiers', async () => {
    const fixture = createFixture({});
    const csv = `sample_id,value_state,value,raw_value\n${sampleId},quantified,0,0\n${sampleId},below_loq,,<0.5\n`;
    const response = await fixture.send('projects.uwm.lab.import', { body: csvUpload(csv) });
    expect(response.status).toBe(201);
    const [zero, censored] = fixture.tables.lab_results ?? [];
    expect(zero?.value).toBe(0);
    expect(censored && 'value' in censored).toBe(false);
    expect(censored?.raw_value).toBe('<0.5');
    expect(censored?.provenance).toMatchObject({ import: { row: 3 } });
    expect(fixture.uploads).toHaveLength(1);
  });

  test('writes nothing when one imported row is invalid or not permitted', async () => {
    for (const row of [`${sampleId},quantified,<0.5,x`, `${hiddenSampleId},unknown,,`]) {
      const fixture = createFixture({});
      const csv = `sample_id,value_state,value,raw_value\n${sampleId},unknown,,\n${row}\n`;
      const response = await fixture.send('projects.uwm.lab.import', { body: csvUpload(csv) });
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        error: { rows: [{ row: 3 }], rejected_rows: [3] },
      });
      expect(fixture.tables.lab_results).toEqual([]);
    }
  });

  test('reports the exact partial import count and failed row without relabeling the failure', async () => {
    const fixture = createFixture({ failLabInsertAt: 2 });
    const csv = `sample_id,value_state\n${sampleId},unknown\n${sampleId},unknown\n`;

    const response = await fixture.send('projects.uwm.lab.import', { body: csvUpload(csv) });

    expect(response.status).toBe(500);
    expect(response.body).toMatchObject({
      error: { code: 'import_incomplete', imported_count: 1, failed_row: 3 },
      data: { imported: 1, failed: { row: 3 } },
    });
    expect(fixture.tables.lab_results).toHaveLength(1);
  });

  test('imports XLSX and exports raw and normalized CSV and XLSX', async () => {
    const fixture = createFixture({});
    const workbook = await writeXlsxAsync({
      rows: [
        ['sample_id', 'value_state', 'value', 'raw_value'],
        [sampleId, 'quantified', '1.5', '1.50'],
      ],
    });
    const imported = await fixture.send('projects.uwm.lab.import', {
      body: {
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        base64: Buffer.from(workbook).toString('base64'),
      },
    });
    expect(imported.status).toBe(201);

    const raw = await fixture.send('projects.uwm.science.export', {
      query: { resource: 'lab_result', format: 'csv', representation: 'raw' },
    });
    const table = parseCsv(String(raw.body));
    expect(table.ok && table.data.rows[0]).not.toContain('value');
    expect(table.ok && table.data.rows[1]).toContain('1.50');

    const normalized = await fixture.send('projects.uwm.science.export', {
      query: { resource: 'lab_result', format: 'xlsx', representation: 'normalized' },
    });
    const read = await readXlsxAsync(normalized.body as Uint8Array);
    expect(read.ok && read.data.rows[0]).toContain('value');
    expect(read.ok && read.data.rows[1]).toContain('1.5');
  });
});

describe('trusted Urban Water Monitor event operations', () => {
  test('persists complete scenario provenance, bounds and actual computation time only after the declared write succeeds', async () => {
    const fixture = createFixture({});
    const response = await fixture.send('projects.uwm.scenarios.calculate', {
      body: {
        persist: true,
        input: {
          scenarioId: 'baseline',
          pollutant: 'zinc',
          intervalStart: '2026-01-01T00:00:00.000Z',
          intervalEnd: '2026-01-01T01:00:00.000Z',
          concentration: { point: 2, lower: 1, upper: 3 },
          concentrationUnit: 'mg/L',
          runoff: {
            kind: 'measured_runoff_volume',
            volume: { point: 10, lower: 8, upper: 12 },
            unit: 'm3',
          },
          provenance: {
            modelName: 'screening',
            modelVersion: '1',
            inputBasis: 'study',
            sources: [{ reference: 'study-1', basis: 'field study' }],
          },
        },
      },
    });
    expect(response.status).toBe(200);
    expect(fixture.tables.model_estimates?.[0]).toMatchObject({
      parameter: 'zinc',
      computed_at: expect.any(String),
      provenance: {
        kind: 'researcher_assumptions',
        bounds: { downstream_load: { lower: 0.008, point: 0.02, upper: 0.036000000000000004 } },
      },
    });
  });

  test('persists a calibrated effect in canonical fields and compares only visible compatible evidence', async () => {
    const fixture = createFixture({});
    const sample = fixture.tables.samples?.[0];
    if (!sample) throw new Error('Missing sample fixture');
    sample.interval_start = '2026-01-01T00:00:00.000Z';
    sample.interval_end = '2026-01-02T00:00:00.000Z';
    fixture.tables.bioassay_results = [
      {
        id: '33333333-3333-4333-8333-333333333333',
        sample_id: sampleId,
        assay_name: 'assay',
        effect_endpoint: 'endpoint',
        method: 'method',
        value_state: 'quantified',
        quality_status: 'accepted',
        value: 7,
        unit: 'effect-unit',
      },
    ];
    const prediction = await fixture.send('projects.uwm.effects.predict', {
      body: {
        sampleId,
        inputValue: 2,
        inputUnit: 'input-unit',
        persist: true,
        assumptions: {
          id: 'model-1',
          version: 'v1',
          assay_name: 'assay',
          effect_endpoint: 'endpoint',
          method: 'method',
          input_name: 'input',
          input_unit: 'input-unit',
          output_unit: 'effect-unit',
          input_range: { minimum: 0, maximum: 10 },
          calibration: {
            provenance: 'study-1',
            relation: { kind: 'linear', intercept: 1, slope: 2 },
            reported_uncertainty: 0.5,
            uncertainty_basis: 'study interval',
          },
        },
      },
    });
    expect(prediction).toMatchObject({ status: 200 });
    expect(fixture.tables.model_estimates).toHaveLength(1);
    const estimate = fixture.tables.model_estimates?.[0];
    expect(estimate).toMatchObject({
      model_name: 'model-1',
      model_version: 'v1',
      parameter: 'endpoint',
      value: 5,
      unit: 'effect-unit',
      provenance: {
        kind: 'calibrated_effect_prediction',
        sample_id: sampleId,
        calibration_provenance: 'study-1',
      },
    });
    const comparison = await fixture.send('projects.uwm.effects.compare', {
      body: {
        bioassayId: '33333333-3333-4333-8333-333333333333',
        sampleId,
        estimateIds: [estimate?.id],
      },
    });
    expect(comparison.body).toMatchObject({ data: [{ difference: 2 }] });
    const bioassay = fixture.tables.bioassay_results?.[0];
    if (!bioassay) throw new Error('Missing bioassay fixture');
    bioassay.method = 'different method';
    const incompatible = await fixture.send('projects.uwm.effects.compare', {
      body: {
        bioassayId: '33333333-3333-4333-8333-333333333333',
        sampleId,
        estimateIds: [estimate?.id],
      },
    });
    expect(incompatible.body).toEqual({ data: [] });
  });

  test('executes the published pollutant-load rule without manufacturing a measurement', async () => {
    const fixture = createFixture({});
    const response = await fixture.send('projects.uwm.scenarios.calculate', {
      body: {
        input: {
          scenarioId: 'baseline',
          pollutant: 'zinc',
          intervalStart: '2026-01-01T00:00:00.000Z',
          intervalEnd: '2026-01-01T01:00:00.000Z',
          concentration: { point: 2, lower: 1, upper: 3 },
          concentrationUnit: 'mg/L',
          runoff: {
            kind: 'measured_runoff_volume',
            volume: { point: 10, lower: 8, upper: 12 },
            unit: 'm3',
          },
          provenance: {
            modelName: 'screening',
            modelVersion: '1',
            inputBasis: 'study',
            sources: [],
          },
        },
      },
    });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      data: { status: 'incomplete', diagnostics: [{ kind: 'missing_input' }] },
    });
  });

  test('passes only visible records without stored nulls to the template rules', async () => {
    const fixture = createFixture({});
    const response = await fixture.send('projects.uwm.events.candidates', {
      body: {
        rules: [
          { kind: 'overflow', above: 0, unit: 'count', maximumGapMinutes: 5, basis: 'study' },
        ],
      },
    });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ data: [{ id: 'visible', value: 1 }] });
    const invalid = await fixture.send('projects.uwm.events.candidates', {
      body: { rules: [{ kind: 'overflow', above: 0, unit: 'count', maximumGapMinutes: 5 }] },
    });
    expect(invalid.status).toBe(400);
  });
});

function jsonUpload(value: unknown) {
  return {
    contentType: 'application/json',
    name: 'metadata.json',
    base64: Buffer.from(JSON.stringify(value)).toString('base64'),
  };
}

function metadataEnvelope() {
  return {
    profile: {
      profile: UWM_SCIENTIFIC_EXCHANGE_PROFILE.id,
      version: UWM_SCIENTIFIC_EXCHANGE_PROFILE.version,
    },
    records: [
      {
        resource: 'scientific_variable',
        identity: { fields: { canonical_id: 'urn:variable:temperature' } },
        record: { canonical_id: 'urn:variable:temperature', name: 'Temperature' },
      },
    ],
  };
}

function csvUpload(csv: string) {
  return { contentType: 'text/csv', base64: Buffer.from(csv).toString('base64') };
}

function createFixture(options: {
  access?: 'public' | 'signed';
  caller?: UwmCaller | undefined;
  failLabInsertAt?: number;
  failMetadataInsert?: boolean;
  roleGrants?: CreateTrustedUwmHostInput['roleGrants'];
}) {
  const tables: Record<string, DbRecord[]> = {
    samples: [
      { id: sampleId, qr_code: 'S-1' },
      { id: hiddenSampleId, qr_code: 'S-2', hidden: true },
    ],
    reports: [
      { id: 'draft', title: 'Draft', status: 'draft' },
      { id: 'approved', title: 'Approved', status: 'approved' },
    ],
    dataset_versions: [
      {
        id: 'version-visible',
        provider: 'BAFU',
        license: 'CC BY 4.0',
        version: '2026-01',
        representation: 'normalized',
        file_name: 'river.csv',
        uri: 'https://data.invalid/river.csv',
        checksum: 'sha256:source',
      },
      {
        id: 'version-hidden',
        provider: 'BAFU',
        license: 'CC BY 4.0',
        version: '2026-01',
        representation: 'normalized',
        file_name: 'river.csv',
        uri: 'https://data.invalid/river.csv',
        checksum: 'sha256:source',
        hidden: true,
      },
    ],
    environmental_observations: [
      { id: 'visible', value: 1, unit: null },
      { id: 'secret', value: 2, hidden: true },
    ],
    scientific_variables: [
      {
        id: 'variable-visible',
        canonical_id: 'urn:variable:temperature',
        name: 'Temperature',
        domain: 'physical',
        default_unit: 'degC',
        sample_medium: 'water',
      },
    ],
    variable_identifiers: [
      {
        id: 'identifier-visible',
        variable_id: 'variable-visible',
        provider: 'BAFU',
        identifier: 'temperature',
      },
    ],
    lab_results: [],
    model_estimates: [],
    media: [],
    published_datasets: [],
    published_reports: [],
  };
  const calls: string[] = [];
  const uploads: Uint8Array[] = [];
  const { definition, dataSources } = createDeclaration();
  const caller = 'caller' in options ? options.caller : scientist;
  const operations = [
    ...Object.values(definition.endpoints).flatMap(({ operations: declared }) =>
      Object.keys(declared),
    ),
    'projects.uwm.files.upload',
    'projects.uwm.context.read',
    'projects.uwm.files.download',
    'projects.uwm.lab.import',
    'projects.uwm.science.export',
    'projects.uwm.scientific-metadata.exchange',
    'projects.uwm.scientific-metadata.import',
    'projects.uwm.events.candidates',
    'projects.uwm.scenarios.calculate',
    'projects.uwm.scenarios.compare',
    'projects.uwm.effects.predict',
    'projects.uwm.effects.compare',
    'projects.uwm.effects.bgi.compare',
  ];
  const input: CreateTrustedUwmHostInput = {
    appId: 'urban-water-monitor',
    scope,
    definition,
    dataSources,
    adapter: createMemoryAdapter(
      tables,
      calls,
      options.failLabInsertAt,
      options.failMetadataInsert,
    ),
    files: {
      bucket: 'private',
      adapter: {
        upload: async ({ body, bucket, path }) => {
          uploads.push(body);
          return { ok: true, data: { asset: { bucket, path, publicUrl: 'https://public' } } };
        },
        resolve: async ({ bucket, path }) => ({
          ok: true,
          data: {
            asset: {
              bucket,
              path,
              access: options.access ?? 'signed',
              url: 'https://storage.invalid/signed',
            },
          },
        }),
      },
    },
    eventRules: createRules(),
    roleGrants: options.roleGrants ?? { research_team: operations },
    isRecordVisibleAsync: async ({ record }) => record.hidden !== true,
    authenticateCallerAsync: async () => caller,
  };
  const host = createTrustedUwmHost(input);
  return {
    calls,
    tables,
    uploads,
    send: (operationId: string, request: Partial<ApiRequest> = {}) =>
      host.runtime.dispatchAsync({
        headers: {},
        params: {},
        query: {},
        ...request,
        operationId,
        method: host.runtime.getBinding(operationId)?.method ?? 'GET',
      }),
  };
}

function createRules(): UwmEventRules {
  return {
    createCandidates: (observations) => observations,
    assessEvent: () => ({}),
    rankSamplingLocations: () => [],
    compareModelEstimates: () => [],
  };
}

function createDeclaration() {
  const field = (name: string, type: DbFieldDefinition['type'] = 'text'): DbFieldDefinition => ({
    name,
    type,
  });
  const base = [field('id', 'uuid')];
  const entities: Record<string, { table: string; fields: DbFieldDefinition[] }> = {
    sample: {
      table: 'samples',
      fields: [
        ...base,
        field('qr_code'),
        field('interval_start', 'datetime'),
        field('interval_end', 'datetime'),
      ],
    },
    bioassay_result: {
      table: 'bioassay_results',
      fields: [
        ...base,
        field('sample_id', 'uuid'),
        field('assay_name'),
        field('effect_endpoint'),
        field('method'),
        field('value_state'),
        field('quality_status'),
        field('value', 'number'),
        field('unit'),
      ],
    },
    lab_result: {
      table: 'lab_results',
      fields: [
        ...base,
        field('sample_id', 'uuid'),
        field('value_state'),
        field('value', 'number'),
        field('raw_value'),
        field('recorded_by'),
        field('ingested_at', 'datetime'),
        field('provenance', 'json'),
      ],
    },
    media: { table: 'media', fields: [...base, field('uri')] },
    published_report: {
      table: 'published_reports',
      fields: [...base, field('report_id'), field('title')],
    },
    published_dataset: {
      table: 'published_datasets',
      fields: [
        ...base,
        field('dataset_version_id'),
        field('title'),
        field('provider'),
        field('license'),
        field('version'),
        field('representation'),
        field('file_name'),
        field('uri'),
        field('checksum'),
      ],
    },
    environmental_observation: {
      table: 'environmental_observations',
      fields: [...base, field('value', 'number'), field('unit')],
    },
    model_estimate: {
      table: 'model_estimates',
      fields: [
        ...base,
        field('parameter'),
        field('value', 'number'),
        field('unit'),
        field('model_name'),
        field('model_version'),
        field('interval_start', 'datetime'),
        field('interval_end', 'datetime'),
        field('computed_at', 'datetime'),
        field('uncertainty', 'number'),
        field('uncertainty_basis'),
        field('provenance', 'json'),
      ],
    },
    scientific_variable: {
      table: 'scientific_variables',
      fields: [
        ...base,
        field('canonical_id'),
        field('name'),
        field('domain'),
        field('default_unit'),
        field('sample_medium'),
      ],
    },
    variable_identifier: {
      table: 'variable_identifiers',
      fields: [...base, field('variable_id', 'uuid'), field('provider'), field('identifier')],
    },
  };
  const dataSources: Record<string, DatabaseDataSourceConfig> = {
    db: {
      id: 'db',
      kind: 'database',
      name: 'Test',
      adapter: { id: 'memory', kind: 'database', packageName: 'memory', exportName: 'memory' },
      endpoints: {},
      collections: Object.fromEntries(
        Object.values(entities).map(({ table, fields }) => [table, { name: table, fields }]),
      ),
      metadata: {
        relationships: [
          { collection: 'lab_results', field: 'sample_id', references: 'samples' },
          { collection: 'published_reports', field: 'report_id', references: 'reports' },
          {
            collection: 'published_datasets',
            field: 'dataset_version_id',
            references: 'dataset_versions',
          },
        ],
        publishedCollections: ['published_reports', 'published_datasets'],
      },
    },
  };
  const definition: InternalRestApiDefinition = {
    id: 'urban-water-monitor',
    name: 'Urban Water Monitor',
    origin: 'internal',
    protocol: 'rest',
    basePath: '/api/urban-water-monitor',
    endpoints: Object.fromEntries(
      Object.entries(entities).map(([resource, { table }]) => [
        resource,
        {
          id: resource,
          kind: 'database',
          path: `/${resource}`,
          operations: Object.fromEntries(
            (
              [
                ['list', 'read', 'select', 'GET', '/'],
                ['get', 'read', 'findById', 'GET', '/:id'],
                ['create', 'create', 'insert', 'POST', '/'],
                ['update', 'update', 'update', 'PATCH', '/:id'],
              ] as const
            ).map(([verb, intent, operation, method, path]) => [
              `${resource}.${verb}`,
              {
                id: `${resource}.${verb}`,
                intent,
                method,
                path,
                protocol: 'database',
                database: { dataSourceId: 'db', collection: table, operations: [operation] },
                ...(verb === 'list'
                  ? { pagination: { kind: 'limit-offset', limitParameter: 'limit' } }
                  : {}),
              },
            ]),
          ),
        },
      ]),
    ),
  };
  return { definition, dataSources };
}

function createMemoryAdapter(
  tables: Record<string, DbRecord[]>,
  calls: string[],
  failLabInsertAt: number | undefined,
  failMetadataInsert: boolean | undefined,
): DbAdapter {
  const rows = (table: string) => (tables[table] ??= []);
  const matches = (row: DbRecord, filters: readonly DbFilter[] = []) =>
    filters.every(({ field, value }) => row[field] === value);
  const insertCounts = { lab_results: 0 };
  const adapter = {
    capabilities: { realtime: false, returning: true, transactions: false },
    select: async ({ table, filters }: { table: string; filters?: readonly DbFilter[] }) => {
      calls.push(`select:${table}`);
      return { ok: true, data: rows(table).filter((row) => matches(row, filters)) };
    },
    findById: async ({ table, id }: { table: string; id: string }) => ({
      ok: true,
      data: rows(table).find((row) => row.id === id) ?? null,
    }),
    insert: async ({ table, values }: { table: string; values: DbRecord }) => {
      calls.push(`insert:${table}`);
      if (table === 'scientific_variables' && failMetadataInsert) {
        return { ok: false as const, error: { code: 'write_failed', message: 'not exposed' } };
      }
      if (table === 'lab_results') {
        insertCounts.lab_results += 1;
        if (insertCounts.lab_results === failLabInsertAt) {
          return { ok: false as const, error: { code: 'write_failed', message: 'not exposed' } };
        }
      }
      rows(table).push(values);
      return { ok: true, data: [values] };
    },
    update: async (input: { table: string; filters: readonly DbFilter[]; values: DbRecord }) => {
      const changed = rows(input.table).filter((row) => matches(row, input.filters));
      changed.forEach((row) => Object.assign(row, input.values));
      return { ok: true, data: changed };
    },
    delete: async () => ({ ok: true, data: [] }),
  };
  return adapter as unknown as DbAdapter;
}
