import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import { materializeTemplateRevision } from '@ankhorage/templates';

import type {
  Project,
  ProjectManifestRevision,
  ProjectTemplateSelection,
} from '../../../types/projects.js';

import {
  createMaterializationFileSystem,
  type MaterializationFile,
} from './createMaterializationFileSystem.js';
import { readApplicationOwnedFilesAsync } from './readApplicationOwnedFilesAsync.js';

/*** Source manifest and asset files from their single owner: the application or a verified Template. */
export async function readProjectContentFilesAsync(
  input: ReadProjectContentFilesInput,
): Promise<readonly MaterializationFile[]> {
  const { applicationDirectory, configuredTemplate, project, revision } = input;
  if (applicationDirectory !== undefined) {
    if (project.template !== undefined || configuredTemplate !== undefined) {
      throw new Error(
        `Project '${project.id}' cannot be both application-owned and template-based.`,
      );
    }
    return readApplicationOwnedFilesAsync(applicationDirectory, revision.manifest);
  }
  const template = selectProjectTemplate(project, configuredTemplate);
  const stagingDirectory = await mkdtemp(`${dirname(input.targetDirectory)}/.ankhorage-projects-`);
  try {
    const seed = await materializeTemplateRevision({
      cwd: stagingDirectory,
      projectSlug: revision.manifest.metadata.slug,
      template,
      manifest: revision.manifest,
    });
    return await readTemplateFilesAsync(seed.projectPath, seed.createdFiles);
  } finally {
    await rm(stagingDirectory, { recursive: true, force: true });
  }
}

type ReadProjectContentFilesInput = Readonly<{
  applicationDirectory: string | undefined;
  configuredTemplate: ProjectTemplateSelection | undefined;
  project: Project;
  revision: ProjectManifestRevision;
  targetDirectory: string;
}>;

/*** Select persisted provenance when available, otherwise retain the verified legacy selector path. */
function selectProjectTemplate(
  project: Project,
  configuredTemplate: ProjectTemplateSelection | undefined,
): ProjectTemplateSelection {
  const { template } = project;
  if (template === undefined) {
    if (configuredTemplate === undefined) {
      throw new Error(`Project '${project.id}' has no verified template provenance.`);
    }
    return configuredTemplate;
  }
  if (
    configuredTemplate !== undefined &&
    (configuredTemplate.category !== template.category || configuredTemplate.slug !== template.slug)
  ) {
    throw new Error(`Project '${project.id}' template provenance conflicts with the materializer.`);
  }
  return { category: template.category, slug: template.slug };
}

/*** Read exactly the files reported by Templates while keeping every path inside its staging project. */
async function readTemplateFilesAsync(
  projectPath: string,
  files: readonly string[],
): Promise<readonly MaterializationFile[]> {
  const fileSystem = createMaterializationFileSystem();
  return Promise.all(
    files.map(async (relativePath) => ({
      relativePath: fileSystem.assertSafeRelativePath(projectPath, relativePath),
      source: await readFile(resolve(projectPath, relativePath)),
    })),
  );
}
