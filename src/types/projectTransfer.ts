import type { MediaStorageAdapter, StorageAdapter } from '@ankhorage/contracts/storage';

import type { ProjectRepository } from '../features/projects/ports/ProjectRepository.js';
import type { Project } from './projects.js';

/*** Stable, provider-neutral identity of one app-owned asset referenced by a project. */
export type ProjectAssetReference = Readonly<{ bucket: string; path: string }>;

/*** The trusted source of a transfer: project persistence plus URL resolution for its assets. */
export type ProjectTransferSource = Readonly<{
  repository: ProjectRepository;
  assets: Pick<MediaStorageAdapter, 'resolve'>;
}>;

/*** The trusted destination of a transfer: project persistence plus asset upload. */
export type ProjectTransferDestination = Readonly<{
  repository: ProjectRepository;
  assets: Pick<StorageAdapter, 'upload'>;
}>;

/*** Which side of a transfer a trusted host is asked to authorize. */
export type ProjectTransferAuthorizationRequest = Readonly<{
  side: 'source' | 'destination';
  projectId: string;
}>;

export type TransferProjectInput = Readonly<{
  id: string;
  source: ProjectTransferSource;
  destination: ProjectTransferDestination;
  /** Retrieves resolved asset URLs; supplied by the trusted host. */
  fetch: typeof fetch;
  /** Server-verified decision for the acting identity; a falsy result rejects before any write. */
  authorizeAsync: (request: ProjectTransferAuthorizationRequest) => Promise<boolean>;
}>;

export type ProjectTransferResult = Readonly<{
  project: Project;
  outcome: 'created' | 'fast-forwarded' | 'unchanged';
  assets: readonly ProjectAssetReference[];
}>;
