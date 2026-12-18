import type { Project, ProjectManifestRevision } from '../../../types/projects.js';

export interface ProjectMaterializer {
  materializeAsync(
    input: Readonly<{ project: Project; revision: ProjectManifestRevision }>,
  ): Promise<unknown>;
}

export interface ProjectRepository {
  createAsync(project: Project): Promise<void>;
  deleteAsync(id: string): Promise<null | Project>;
  listAsync(): Promise<readonly Project[]>;
  readAsync(id: string): Promise<null | Project>;
  updateAsync(id: string, update: (project: Project) => null | Project): Promise<null | Project>;
}
