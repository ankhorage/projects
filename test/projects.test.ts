import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'bun:test';
import { composeAuthorizedApiRuntime } from '@ankhorage/api';
import type { AppManifest } from '@ankhorage/contracts';
import type {
  DataOperationConfig,
  DataOperationIntent,
  DataOperationMethod,
  InternalRestApiDefinition,
} from '@ankhorage/contracts/data';
import { createFsDbAdapter } from '@ankhorage/db-fs';
import { CAPABILITIES } from '../src/capabilities/index.js';
import {
  createProjectRepositoryDb,
  createProjectRepositoryLocalAsync,
  createProjectsApiHandlerResolver,
  projects,
} from '../src/index.js';
import type { Project, ProjectRepository } from '../src/index.js';

const directories: string[] = [];

afterEach(async () =>
  Promise.all(
    directories.map(async (directory) => rm(directory, { recursive: true, force: true })),
  ),
);

describe('projects', () => {
  test('publishes project capabilities for CRUD, persisted revisions, and explicit materialization', () => {
    expect(CAPABILITIES.map((capability) => capability.id)).toEqual([
      'projects.list',
      'projects.read',
      'projects.create',
      'projects.update',
      'projects.save',
      'projects.restore',
      'projects.reload',
      'projects.revision',
      'projects.materialize',
      'projects.delete',
      'projects.zefix.search',
      'projects.zefix.get-by-uid',
      'projects.zefix.legal-forms.list',
      'projects.uwm.context.read',
      'projects.uwm.files.upload',
      'projects.uwm.files.download',
      'projects.uwm.lab.import',
      'projects.uwm.science.export',
      'projects.uwm.events.candidates',
      'projects.uwm.events.evidence',
      'projects.uwm.measurements.compare',
      'projects.uwm.sources.record',
      'projects.uwm.sources.retrieve',
      'projects.uwm.nawa-trend.record',
      'projects.uwm.radar.retrieve',
      'projects.uwm.radar.record',
      'projects.uwm.scenarios.calculate',
      'projects.uwm.scenarios.compare',
      'projects.uwm.effects.predict',
      'projects.uwm.effects.compare',
      'projects.uwm.effects.bgi.compare',
      'projects.uwm.scientific-metadata.exchange',
      'projects.uwm.scientific-metadata.import',
      'projects.social.drafts.create',
      'projects.social.drafts.list',
      'projects.social.content.list',
      'projects.social.drafts.read',
      'projects.social.drafts.update',
      'projects.social.drafts.delete',
      'projects.social.media.upload',
      'projects.social.media.list',
      'projects.social.media.read',
      'projects.social.media.content',
      'projects.social.media.remove',
      'projects.social.capabilities.read',
      'projects.social.content.validate',
      'projects.social.preview.prepare',
      'projects.social.analytics.capabilities',
      'projects.social.analytics.retrieve',
      'projects.social.connections.list',
      'projects.social.connections.connect',
      'projects.social.connections.complete',
      'projects.social.connections.cancel',
      'projects.social.connections.reconnect',
      'projects.social.connections.refresh',
      'projects.social.connections.health',
      'projects.social.connections.destinations.list',
      'projects.social.connections.disconnect',
      'projects.social.connections.revocation.reconcile',
      'projects.social.publications.prepare',
      'projects.social.publications.publish',
      'projects.social.publications.schedule',
      'projects.social.publications.cancel',
      'projects.social.publications.execution.status',
      'projects.social.publications.approval.status',
      'projects.social.publications.approval.resolve',
      'projects.social.publications.scheduled.list',
      'projects.social.publications.calendar.list',
      'projects.social.publications.history.list',
      'projects.social.publications.receipts.list',
    ]);
    expect(
      CAPABILITIES.every((capability) => capability.owner === '@ankhorage/projects'),
    ).toBeTrue();
  });

  test('creates, lists, reads, updates, and deletes a persisted project', async () => {
    const directory = await createDirectoryAsync();
    const repository = await createProjectRepositoryLocalAsync({ directory });
    const created = await projects.create(
      repository,
      { name: '  First project  ' },
      new Date('2026-11-14T10:00:00.000Z'),
    );

    expect(created.name).toBe('First project');
    expect(created.id).toBe('first-project');
    expect(await projects.list(repository)).toEqual([created]);
    expect(await projects.read(repository, created.id)).toEqual(created);

    const updated = await projects.update(
      repository,
      { id: created.id, name: 'Second project' },
      new Date('2026-11-14T11:00:00.000Z'),
    );
    expect(updated).toEqual({
      ...created,
      name: 'Second project',
      updatedAt: '2026-11-14T11:00:00.000Z',
    });
    expect(await projects.delete(repository, created.id)).toEqual(updated);
    expect(await projects.read(repository, created.id)).toBeNull();
  });

  test('retains verified template provenance across save and reload without inferring it for legacy projects', async () => {
    const directory = await createDirectoryAsync();
    const repository = await createProjectRepositoryLocalAsync({ directory });
    const created = await projects.create(repository, {
      name: 'Template project',
      template: { category: 'books_reading', slug: 'reader' },
    });

    expect(created.template).toEqual({
      category: 'books_reading',
      slug: 'reader',
      selector: 'books_reading/reader',
    });
    const saved = await projects.save(repository, {
      id: created.id,
      manifest: createManifest(),
      expectedRevisionId: null,
    });
    expect(saved?.template).toEqual(created.template);
    const updated = await projects.update(repository, { id: created.id, name: 'Renamed template' });
    expect(updated?.template).toEqual(created.template);
    const restored = await projects.restore(repository, {
      id: created.id,
      revisionId: saved?.manifest.draft?.revisionId ?? '',
      expectedRevisionId: saved?.manifest.draft?.revisionId ?? null,
    });
    expect(restored?.template).toEqual(created.template);
    expect((await projects.reload(repository, { id: created.id }))?.draft).not.toBeNull();
    expect((await projects.read(repository, created.id))?.template).toEqual(created.template);

    const legacy = await projects.create(repository, { name: 'Legacy project' });
    expect(legacy.template).toBeUndefined();
  });

  test('rejects traversal identities and does not follow a project-file symlink', async () => {
    const directory = await createDirectoryAsync();
    const repository = await createProjectRepositoryLocalAsync({ directory });
    const target = join(directory, 'outside.json');
    const id = 'first-project';
    await mkdir(join(directory, 'projects'));
    await writeFile(target, '{"secret":true}');
    await symlink(target, join(directory, 'projects', `${id}.json`));

    await expect(projects.read(repository, '../outside')).rejects.toThrow(
      'Project identity is invalid.',
    );
    await expect(createProjectRepositoryLocalAsync({ directory })).rejects.toThrow(
      'must be a regular file',
    );
    expect(await readFile(target, 'utf8')).toBe('{"secret":true}');
  });

  test('rejects a symlinked database table file for reads and writes', async () => {
    const directory = await createDirectoryAsync();
    const repository = await createProjectRepositoryLocalAsync({ directory });
    const table = join(directory, 'projects.json');
    const target = join(directory, 'outside.json');
    await projects.create(repository, { name: 'First project' });
    await writeFile(target, '[]');
    await rm(table);
    await symlink(target, table);

    await expect(projects.list(repository)).rejects.toThrow('symbolic links are not allowed');
    await expect(projects.create(repository, { name: 'Second project' })).rejects.toThrow(
      'symbolic links are not allowed',
    );
    expect(await readFile(target, 'utf8')).toBe('[]');
  });

  test('retains the legacy source without recreating a deleted database project', async () => {
    const directory = await createDirectoryAsync();
    await mkdir(join(directory, 'projects'));
    const file = join(directory, 'projects', 'first-project.json');
    const stored =
      '{"version":1,"project":{"id":"first-project","name":"First project","createdAt":"2026-11-14T10:00:00.000Z","updatedAt":"2026-11-14T10:30:00.000Z"}}';
    await writeFile(file, stored);
    const repository = await createProjectRepositoryLocalAsync({ directory });

    expect((await repository.deleteAsync('first-project'))?.id).toBe('first-project');
    expect(await readFile(file, 'utf8')).toBe(stored);
    expect(
      await projects.read(await createProjectRepositoryLocalAsync({ directory }), 'first-project'),
    ).toBeNull();
  });

  test('updates the project snapshot supplied by the atomic repository operation', async () => {
    const current: Project = {
      id: 'first-project',
      name: 'Current project',
      createdAt: '2026-11-14T10:00:00.000Z',
      updatedAt: '2026-11-14T10:30:00.000Z',
      manifest: { draft: null, revisions: [] },
    };
    const repository: ProjectRepository = {
      listAsync: async () => [],
      readAsync: async () => {
        throw new Error('Update must not read outside the repository mutation.');
      },
      createAsync: async () => undefined,
      updateAsync: async (id, update) => (id === current.id ? update(current) : null),
      deleteAsync: async () => null,
    };

    expect(
      await projects.update(
        repository,
        { id: current.id, name: 'Updated project' },
        new Date('2026-11-14T11:00:00.000Z'),
      ),
    ).toEqual({ ...current, name: 'Updated project', updatedAt: '2026-11-14T11:00:00.000Z' });
  });

  test('migrates a published W1 project file once without changing its identity or timestamps', async () => {
    const directory = await createDirectoryAsync();
    await mkdir(join(directory, 'projects'));
    const file = join(directory, 'projects', 'first-project.json');
    const w1 = {
      version: 1,
      project: {
        id: 'first-project',
        name: 'First project',
        createdAt: '2026-11-14T10:00:00.000Z',
        updatedAt: '2026-11-14T10:30:00.000Z',
      },
    };
    await writeFile(file, JSON.stringify(w1));
    const repository = await createProjectRepositoryLocalAsync({ directory });

    expect(await projects.read(repository, 'first-project')).toEqual({
      ...w1.project,
      manifest: { draft: null, revisions: [] },
    });
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual(w1);

    const saved = await projects.save(repository, {
      id: 'first-project',
      manifest: createManifest(),
      expectedRevisionId: null,
    });
    expect(saved).toMatchObject({
      id: w1.project.id,
      createdAt: w1.project.createdAt,
      updatedAt: expect.any(String),
      manifest: { draft: { revisionId: 'revision-1' }, revisions: [{ id: 'revision-1' }] },
    });
    expect(await projects.read(repository, 'first-project')).toEqual(saved);
  });

  test('does not downgrade an invalid current project document into a W1 migration', async () => {
    const directory = await createDirectoryAsync();
    await mkdir(join(directory, 'projects'));
    const file = join(directory, 'projects', 'first-project.json');
    await writeFile(
      file,
      JSON.stringify({
        version: 1,
        project: {
          id: 'first-project',
          name: 'First project',
          createdAt: '2026-11-14T10:00:00.000Z',
          updatedAt: '2026-11-14T10:30:00.000Z',
          manifest: { draft: null, revisions: 'not-an-array' },
        },
      }),
    );

    await expect(createProjectRepositoryLocalAsync({ directory })).rejects.toThrow('is invalid');
  });

  test('repeats a W2 import without changing immutable revisions or asset references', async () => {
    const directory = await createDirectoryAsync();
    await mkdir(join(directory, 'projects'));
    const manifest = {
      ...createManifest(),
      media: {
        assets: {
          hero: {
            id: 'hero',
            kind: 'image' as const,
            name: 'Hero',
            source: { kind: 'storage' as const, bucket: 'media', path: 'images/hero.png' },
          },
        },
      },
    };
    const project: Project = {
      id: 'first-project',
      name: 'First project',
      createdAt: '2026-11-14T10:00:00.000Z',
      updatedAt: '2026-11-14T10:30:00.000Z',
      manifest: {
        draft: { revisionId: 'revision-1', manifest, savedAt: '2026-11-14T10:30:00.000Z' },
        revisions: [{ id: 'revision-1', manifest, savedAt: '2026-11-14T10:30:00.000Z' }],
      },
    };
    const file = join(directory, 'projects', 'first-project.json');
    const source = JSON.stringify({ version: 1, project });
    await writeFile(file, source);

    expect(
      await projects.read(await createProjectRepositoryLocalAsync({ directory }), project.id),
    ).toEqual(project);
    expect(
      await projects.read(await createProjectRepositoryLocalAsync({ directory }), project.id),
    ).toEqual(project);
    expect(await readFile(file, 'utf8')).toBe(source);
  });

  test('rejects a divergent destination without changing it or its legacy source', async () => {
    const directory = await createDirectoryAsync();
    await mkdir(join(directory, 'projects'));
    const file = join(directory, 'projects', 'first-project.json');
    const source =
      '{"version":1,"project":{"id":"first-project","name":"First project","createdAt":"2026-11-14T10:00:00.000Z","updatedAt":"2026-11-14T10:30:00.000Z"}}';
    await writeFile(file, source);
    const repository = createProjectRepositoryDb({
      db: createFsDbAdapter({ directory }),
      tenantId: 'local',
    });
    await repository.createAsync({
      id: 'first-project',
      name: 'Renamed project',
      createdAt: '2026-11-14T10:00:00.000Z',
      updatedAt: '2026-11-14T10:30:00.000Z',
      manifest: { draft: null, revisions: [] },
    });

    await expect(createProjectRepositoryLocalAsync({ directory })).rejects.toThrow('conflicts');
    expect((await projects.read(repository, 'first-project'))?.name).toBe('Renamed project');
    expect(await readFile(file, 'utf8')).toBe(source);
  });

  test('resolves an overlapping update and delete consistently under canonical CAS', async () => {
    const directory = await createDirectoryAsync();
    const repository = await createProjectRepositoryLocalAsync({ directory });
    const created = await projects.create(repository, { name: 'First project' });
    const [updating, deleting] = await Promise.allSettled([
      repository.updateAsync(created.id, (project) => ({
        ...project,
        name: 'Updated project',
        updatedAt: '2026-11-14T11:00:00.000Z',
      })),
      repository.deleteAsync(created.id),
    ]);
    const current = await projects.read(repository, created.id);

    if (deleting.status === 'fulfilled') {
      expect(deleting.value?.id).toBe(created.id);
      expect(current).toBeNull();
      expect(updating.status).toBe('fulfilled');
    } else {
      expect(String(deleting.reason)).toContain(`Project identity '${created.id}' is busy.`);
      expect(updating.status).toBe('fulfilled');
      expect(current?.name).toBe('Updated project');
    }
  });

  test('saves, reloads, reads, and materializes immutable manifest revisions', async () => {
    const directory = await createDirectoryAsync();
    const repository = await createProjectRepositoryLocalAsync({ directory });
    const project = await projects.create(repository, { name: 'First project' });
    const manifest = createManifest();

    const saved = await projects.save(
      repository,
      { id: project.id, manifest, expectedRevisionId: null },
      new Date('2026-11-14T11:00:00.000Z'),
    );
    const revision = {
      id: 'revision-1',
      manifest,
      savedAt: '2026-11-14T11:00:00.000Z',
    };
    if (saved === null) throw new Error('The created project must be available for saving.');
    expect(saved?.manifest).toEqual({
      draft: { revisionId: revision.id, manifest, savedAt: revision.savedAt },
      revisions: [revision],
    });
    expect(await projects.reload(repository, { id: project.id })).toEqual(saved.manifest);
    expect((await projects.reload(repository, { id: project.id }))?.revisions).toEqual([revision]);
    expect(
      await projects.revision(repository, { id: project.id, revisionId: revision.id }),
    ).toEqual(revision);

    const materialized: string[] = [];
    expect(
      await projects.materialize(
        repository,
        {
          materializeAsync: async ({ revision: materializedRevision }) => {
            materialized.push(materializedRevision.id);
          },
        },
        { id: project.id, revisionId: revision.id },
      ),
    ).toEqual(revision);
    expect(materialized).toEqual([revision.id]);
  });

  test('rejects stale manifest saves without overwriting the current immutable revision', async () => {
    const directory = await createDirectoryAsync();
    const repository = await createProjectRepositoryLocalAsync({ directory });
    const project = await projects.create(repository, { name: 'First project' });
    const first = await projects.save(
      repository,
      { id: project.id, manifest: createManifest(), expectedRevisionId: null },
      new Date('2026-11-14T11:00:00.000Z'),
    );

    await expect(
      projects.save(repository, {
        id: project.id,
        manifest: createManifest(),
        expectedRevisionId: null,
      }),
    ).rejects.toThrow("expected 'null', found 'revision-1'");
    expect((await projects.reload(repository, { id: project.id }))?.revisions).toEqual(
      first?.manifest.revisions,
    );
  });

  test('restores a historical manifest revision as the next immutable revision', async () => {
    const directory = await createDirectoryAsync();
    const repository = await createProjectRepositoryLocalAsync({ directory });
    const project = await projects.create(repository, { name: 'First project' });
    const originalManifest = createManifest();
    const revisedManifest = {
      ...createManifest(),
      metadata: { ...createManifest().metadata, name: 'Revised' },
    };
    await projects.save(
      repository,
      { id: project.id, manifest: originalManifest, expectedRevisionId: null },
      new Date('2026-11-14T11:00:00.000Z'),
    );
    await projects.save(
      repository,
      { id: project.id, manifest: revisedManifest, expectedRevisionId: 'revision-1' },
      new Date('2026-11-14T12:00:00.000Z'),
    );

    const restored = await projects.restore(
      repository,
      { id: project.id, revisionId: 'revision-1', expectedRevisionId: 'revision-2' },
      new Date('2026-11-14T13:00:00.000Z'),
    );

    expect(restored?.manifest.draft).toMatchObject({
      revisionId: 'revision-3',
      manifest: originalManifest,
      savedAt: '2026-11-14T13:00:00.000Z',
    });
    expect(restored?.manifest.revisions.map((revision) => revision.id)).toEqual([
      'revision-1',
      'revision-2',
      'revision-3',
    ]);
  });

  test('preserves historical manifest revisions when restoring one revision', async () => {
    const directory = await createDirectoryAsync();
    const repository = await createProjectRepositoryLocalAsync({ directory });
    const project = await projects.create(repository, { name: 'First project' });
    const originalManifest = createManifest();
    await projects.save(repository, {
      id: project.id,
      manifest: originalManifest,
      expectedRevisionId: null,
    });
    await projects.save(repository, {
      id: project.id,
      manifest: {
        ...createManifest(),
        metadata: { ...createManifest().metadata, name: 'Revised' },
      },
      expectedRevisionId: 'revision-1',
    });
    const history = (await projects.reload(repository, { id: project.id }))?.revisions;

    await projects.restore(repository, {
      id: project.id,
      revisionId: 'revision-1',
      expectedRevisionId: 'revision-2',
    });

    expect(history).toEqual(
      (await projects.reload(repository, { id: project.id }))?.revisions.slice(0, 2),
    );
  });

  test('does not restore a predecessor revision into a replacement project', async () => {
    const manifest = createManifest();
    const predecessor: Project = {
      id: 'first-project',
      name: 'First project',
      createdAt: '2026-11-14T10:00:00.000Z',
      updatedAt: '2026-11-14T10:30:00.000Z',
      manifest: {
        draft: {
          revisionId: 'revision-1',
          manifest,
          savedAt: '2026-11-14T10:30:00.000Z',
        },
        revisions: [
          {
            id: 'revision-1',
            manifest,
            savedAt: '2026-11-14T10:30:00.000Z',
          },
        ],
      },
    };
    const replacement: Project = {
      ...predecessor,
      createdAt: '2026-11-14T11:00:00.000Z',
      updatedAt: '2026-11-14T11:00:00.000Z',
      manifest: { draft: null, revisions: [] },
    };
    const updated: Project[] = [];
    const repository: ProjectRepository = {
      listAsync: async () => [],
      readAsync: async () => predecessor,
      createAsync: async () => undefined,
      updateAsync: async (id, update) => {
        if (id !== replacement.id) return null;
        const result = update(replacement);
        updated.push(result);
        return result;
      },
      deleteAsync: async () => null,
    };

    await expect(
      projects.restore(repository, {
        id: replacement.id,
        revisionId: 'revision-1',
        expectedRevisionId: null,
      }),
    ).resolves.toBeNull();
    expect(updated).toEqual([]);
  });

  test('does not restore a missing manifest revision', async () => {
    const directory = await createDirectoryAsync();
    const repository = await createProjectRepositoryLocalAsync({ directory });
    const project = await projects.create(repository, { name: 'First project' });
    await projects.save(repository, {
      id: project.id,
      manifest: createManifest(),
      expectedRevisionId: null,
    });
    const history = (await projects.reload(repository, { id: project.id }))?.revisions;

    await expect(
      projects.restore(repository, {
        id: project.id,
        revisionId: 'revision-missing',
        expectedRevisionId: 'revision-1',
      }),
    ).resolves.toBeNull();
    expect((await projects.reload(repository, { id: project.id }))?.revisions).toEqual(history);
  });

  test('rejects a stale manifest revision restore without changing history', async () => {
    const directory = await createDirectoryAsync();
    const repository = await createProjectRepositoryLocalAsync({ directory });
    const project = await projects.create(repository, { name: 'First project' });
    await projects.save(repository, {
      id: project.id,
      manifest: createManifest(),
      expectedRevisionId: null,
    });
    await projects.save(repository, {
      id: project.id,
      manifest: {
        ...createManifest(),
        metadata: { ...createManifest().metadata, name: 'Revised' },
      },
      expectedRevisionId: 'revision-1',
    });
    const history = (await projects.reload(repository, { id: project.id }))?.revisions;

    await expect(
      projects.restore(repository, {
        id: project.id,
        revisionId: 'revision-1',
        expectedRevisionId: 'revision-1',
      }),
    ).rejects.toThrow("expected 'revision-1', found 'revision-2'");
    expect((await projects.reload(repository, { id: project.id }))?.revisions).toEqual(history);
  });

  test('persists a revision snapshot independently from later caller mutations', async () => {
    const directory = await createDirectoryAsync();
    const repository = await createProjectRepositoryLocalAsync({ directory });
    const project = await projects.create(repository, { name: 'First project' });
    const manifest = createManifest();
    await projects.save(repository, { id: project.id, manifest, expectedRevisionId: null });
    manifest.metadata.name = 'Mutated outside the repository';

    expect(
      (await projects.reload(repository, { id: project.id }))?.draft?.manifest.metadata.name,
    ).toBe('Example');
  });

  test('accepts exactly one concurrent initial save and rejects the stale one', async () => {
    const directory = await createDirectoryAsync();
    const repository = await createProjectRepositoryLocalAsync({ directory });
    const project = await projects.create(repository, { name: 'First project' });
    const results = await Promise.allSettled([
      projects.save(repository, {
        id: project.id,
        manifest: createManifest(),
        expectedRevisionId: null,
      }),
      projects.save(repository, {
        id: project.id,
        manifest: createManifest(),
        expectedRevisionId: null,
      }),
    ]);
    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(fulfilled[0]?.value).not.toBeNull();
    expect((await projects.reload(repository, { id: project.id }))?.revisions).toHaveLength(1);
  });
});

describe('Projects API handler resolver', () => {
  test('executes only allowed scoped project operations through the API runtime', async () => {
    const directory = await createDirectoryAsync();
    const repository = await createProjectRepositoryLocalAsync({ directory });
    const runtime = composeProjectsApiRuntime(repository, ['projects.create', 'projects.read']);

    expect(
      await runtime.dispatchAsync(
        apiRequest('projects.create', 'POST', {}, { name: 'First project' }),
      ),
    ).toMatchObject({ status: 201, body: { id: 'first-project' } });
    expect(
      await runtime.dispatchAsync(
        apiRequest('projects.read', 'GET', { projectId: 'first-project' }),
      ),
    ).toMatchObject({ status: 200, body: { id: 'first-project' } });
    expect(
      await runtime.dispatchAsync(
        apiRequest('projects.create', 'POST', {}, { name: 'First project' }),
      ),
    ).toMatchObject({ status: 409, body: { error: { code: 'project_conflict' } } });
    expect(
      await runtime.dispatchAsync(apiRequest('projects.create', 'POST', {}, { name: '   ' })),
    ).toMatchObject({ status: 400, body: { error: { code: 'invalid_request' } } });
    expect(await projects.read(repository, 'first-project')).not.toBeNull();
  });

  test('denies before executing a project handler when the API authorization policy rejects it', async () => {
    const directory = await createDirectoryAsync();
    const repository = await createProjectRepositoryLocalAsync({ directory });
    const runtime = composeProjectsApiRuntime(repository, ['projects.create'], false);

    expect(
      await runtime.dispatchAsync(
        apiRequest('projects.create', 'POST', {}, { name: 'First project' }),
      ),
    ).toEqual({
      status: 403,
      headers: { 'content-type': 'application/json' },
      body: { error: { code: 'forbidden', operationId: 'projects.create' } },
    });
    expect(await projects.read(repository, 'first-project')).toBeNull();
  });

  test('returns invalid, missing, failed, and unavailable operation outcomes without crossing boundaries', async () => {
    const directory = await createDirectoryAsync();
    const repository = await createProjectRepositoryLocalAsync({ directory });
    const invalidRuntime = composeProjectsApiRuntime(repository, ['projects.create']);
    const missingRuntime = composeProjectsApiRuntime(repository, ['projects.read']);
    const unavailableRuntime = composeProjectsApiRuntime(repository, ['projects.materialize']);
    const failingRepository: ProjectRepository = {
      listAsync: async () => {
        throw new Error('storage failure');
      },
      readAsync: async () => null,
      createAsync: async () => undefined,
      updateAsync: async () => null,
      deleteAsync: async () => null,
    };
    const failedRuntime = composeProjectsApiRuntime(failingRepository, ['projects.list']);

    expect(
      await invalidRuntime.dispatchAsync(apiRequest('projects.create', 'POST', {}, { name: 42 })),
    ).toMatchObject({ status: 400, body: { error: { code: 'invalid_request' } } });
    expect(
      await missingRuntime.dispatchAsync(
        apiRequest('projects.read', 'GET', { projectId: 'first-project' }),
      ),
    ).toMatchObject({ status: 404, body: { error: { code: 'project_not_found' } } });
    expect(
      await missingRuntime.dispatchAsync(
        apiRequest('projects.read', 'GET', { projectId: 'outside-project' }),
      ),
    ).toMatchObject({ status: 400, body: { error: { code: 'invalid_request' } } });
    expect(
      await unavailableRuntime.dispatchAsync(
        apiRequest('projects.materialize', 'POST', {
          projectId: 'first-project',
          revisionId: 'revision-1',
        }),
      ),
    ).toMatchObject({ status: 503, body: { error: { code: 'materialization_unavailable' } } });
    expect(await failedRuntime.dispatchAsync(apiRequest('projects.list', 'GET'))).toMatchObject({
      status: 500,
      body: { error: { code: 'handler_failed', operationId: 'projects.list' } },
    });
  });

  test('rejects unapproved destructive, mismatched, and out-of-scope operations at resolution', async () => {
    const directory = await createDirectoryAsync();
    const repository = await createProjectRepositoryLocalAsync({ directory });
    const resolver = createProjectsApiHandlerResolver({ repository });
    const definition = createProjectsApiDefinition(['projects.delete']);

    expect(() =>
      composeAuthorizedApiRuntime({
        definition,
        context: { appId: 'app', projectId: 'first-project' },
        resolveHandler: resolver,
        authorizeAsync: () => true,
      }),
    ).toThrow('No approved handler is registered for API operation projects.delete.');
    expect(() =>
      composeAuthorizedApiRuntime({
        definition: createProjectsApiDefinition(['projects.read'], { method: 'POST' }),
        context: { appId: 'app', projectId: 'first-project' },
        resolveHandler: resolver,
        authorizeAsync: () => true,
      }),
    ).toThrow('No approved handler is registered for API operation projects.read.');
    expect(() =>
      composeAuthorizedApiRuntime({
        definition: createProjectsApiDefinition(
          CAPABILITIES.filter(
            (capability) =>
              capability.id !== 'projects.delete' &&
              !capability.id.startsWith('projects.zefix.') &&
              !capability.id.startsWith('projects.social.') &&
              !capability.id.startsWith('projects.uwm.'),
          ).map((capability) => capability.id),
        ),
        context: { appId: 'app', projectId: 'first-project' },
        resolveHandler: resolver,
        authorizeAsync: () => true,
      }),
    ).not.toThrow();
  });
});

/*** Create the smallest canonical AppManifest accepted by the released Contracts parser. */
function createManifest(): AppManifest {
  return {
    metadata: {
      name: 'Example',
      slug: 'example',
      version: '1.0.0',
      category: 'developer_tools',
      themeId: 'default',
    },
    themes: {
      default: {
        id: 'default',
        name: 'Default',
        light: { primaryColor: '#3366ff', harmony: 'analogous' },
        dark: { primaryColor: '#6699ff', harmony: 'analogous' },
      },
    },
    activeThemeId: 'default',
    infra: {
      environments: {
        local: {
          deployment: { compute: { provider: 'local' }, runtime: { provider: 'minikube' } },
          database: { provider: 'supabase', tier: 'dev' },
          objectStorage: { provider: 'supabase', buckets: { media: true } },
          networking: { domain: 'example.test' },
        },
      },
      apis: {},
      modules: {},
    },
    navigator: { type: 'stack', initialRouteName: 'home', routes: [] },
    screens: {},
    settings: { localization: { defaultLocale: 'en', locales: ['en'] } },
  };
}

/*** Create and retain a unique temporary project storage directory. */
async function createDirectoryAsync(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'ankhorage-projects-'));
  directories.push(directory);
  return directory;
}

/*** Compose the released API runtime around the Projects-owned resolver for one scoped test app. */
function composeProjectsApiRuntime(
  repository: ProjectRepository,
  operationIds: readonly string[],
  authorized = true,
) {
  return composeAuthorizedApiRuntime({
    definition: createProjectsApiDefinition(operationIds),
    context: { appId: 'app', projectId: 'first-project' },
    resolveHandler: createProjectsApiHandlerResolver({ repository }),
    authorizeAsync: () => authorized,
  });
}

/*** Create a declared API definition whose operation ids match the fixed Projects capability map. */
function createProjectsApiDefinition(
  operationIds: readonly string[],
  override: Readonly<{ method?: string }> = {},
): InternalRestApiDefinition {
  const operations = Object.fromEntries(
    operationIds.map((id) => {
      const operation = projectOperationDefinition(id, override);
      return [id, operation];
    }),
  );
  const handlers = Object.fromEntries(
    operationIds.map((operationId) => {
      const capability = CAPABILITIES.find((candidate) => candidate.id === operationId);
      if (!capability) throw new Error(`Unknown test project capability '${operationId}'.`);
      return [operationId, { operationId, capability: capability.id }];
    }),
  );

  return {
    id: 'projects-api',
    origin: 'internal',
    protocol: 'rest',
    basePath: '/projects',
    endpoints: { projects: { id: 'projects', kind: 'http', operations } },
    handlers,
  };
}

/*** Define the fixed API intent and HTTP method expected for one Projects capability. */
function projectOperationDefinition(
  id: string,
  override: Readonly<{ method?: DataOperationMethod }>,
): DataOperationConfig {
  const definitions: Readonly<
    Record<string, Readonly<{ intent: DataOperationIntent; method: DataOperationMethod }>>
  > = {
    'projects.list': { intent: 'read', method: 'GET' },
    'projects.read': { intent: 'read', method: 'GET' },
    'projects.create': { intent: 'create', method: 'POST' },
    'projects.update': { intent: 'update', method: 'PATCH' },
    'projects.save': { intent: 'update', method: 'PUT' },
    'projects.restore': { intent: 'update', method: 'PUT' },
    'projects.reload': { intent: 'read', method: 'GET' },
    'projects.revision': { intent: 'read', method: 'GET' },
    'projects.materialize': { intent: 'action', method: 'POST' },
    'projects.delete': { intent: 'delete', method: 'DELETE' },
  };
  const definition = definitions[id];
  if (!definition) throw new Error(`Unknown test project operation '${id}'.`);
  return { id, protocol: 'http', ...definition, method: override.method ?? definition.method };
}

/*** Create one normalized API request without any transport-specific values. */
function apiRequest(
  operationId: string,
  method: string,
  params: Readonly<Record<string, string>> = {},
  body?: unknown,
) {
  return {
    operationId,
    method,
    params,
    query: {},
    headers: {},
    ...(body === undefined ? {} : { body }),
  };
}
