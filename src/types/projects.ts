import type { AppCategory, AppManifest } from '@ankhorage/contracts';

export type Project = Readonly<{
  createdAt: string;
  id: string;
  manifest: ProjectManifest;
  name: string;
  updatedAt: string;
  /** Verified Templates selector retained from template-based project creation. */
  template?: ProjectTemplateSelector;
}>;

/** The category and slug submitted when creating a Project from a published Template. */
export type ProjectTemplateSelection = Readonly<{ category: AppCategory; slug: string }>;

/** Canonical, verified Templates selector persisted as Project-owned provenance. */
export type ProjectTemplateSelector = Readonly<{
  category: AppCategory;
  selector: string;
  slug: string;
}>;

export type CreateProjectInput = Readonly<{ name: string; template?: ProjectTemplateSelection }>;

export type UpdateProjectInput = Readonly<{ id: string; name: string }>;

/*** Persisted draft pointer and immutable AppManifest revision history for one project. */
export type ProjectManifest = Readonly<{
  draft: null | ProjectManifestDraft;
  revisions: readonly ProjectManifestRevision[];
}>;

/*** A persisted draft always points at the immutable revision produced by its last save. */
export type ProjectManifestDraft = Readonly<{
  manifest: AppManifest;
  revisionId: string;
  savedAt: string;
}>;

/*** An immutable, project-local AppManifest snapshot. */
export type ProjectManifestRevision = Readonly<{
  id: string;
  manifest: AppManifest;
  savedAt: string;
}>;

export type SaveProjectManifestInput = Readonly<{
  expectedRevisionId: null | string;
  id: string;
  manifest: AppManifest;
}>;

/*** Restore one project-local immutable revision by saving its manifest as the next revision. */
export type RestoreProjectManifestRevisionInput = Readonly<{
  expectedRevisionId: null | string;
  id: string;
  revisionId: string;
}>;

export type ReloadProjectManifestInput = Readonly<{ id: string }>;

export type MaterializeProjectRevisionInput = Readonly<{
  id: string;
  revisionId: string;
}>;
