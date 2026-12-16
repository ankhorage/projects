import type { StorageAdapter } from '@ankhorage/contracts/storage';
import type { StorageReadAdapter } from '@ankhorage/contracts/storage-read';

import type { ProjectRepository } from '../features/projects/ports/ProjectRepository.js';
import type { Project } from './projects.js';

/*** Stable, provider-neutral identity of one app-owned asset referenced by a project. */
export type ProjectAssetReference = Readonly<{ bucket: string; path: string; storageId?: string }>;

/*** The trusted source of a transfer: project persistence plus caller-scoped asset reads. */
export type ProjectTransferSource = Readonly<{
  repository: ProjectRepository;
  assets: Pick<StorageReadAdapter, 'read'>;
}>;

/*** The trusted destination of a transfer: project persistence plus verified asset writes. */
export type ProjectTransferDestination = Readonly<{
  repository: ProjectRepository;
  assets: Pick<StorageAdapter & StorageReadAdapter, 'read' | 'upload'>;
}>;

/*** Which side of a transfer a trusted host is asked to authorize. */
export type ProjectTransferAuthorizationRequest = Readonly<{
  side: 'source' | 'destination';
  projectId: string;
}>;

/** A trusted host authorization decision for one referenced asset on one transfer side. */
export type ProjectAssetTransferAuthorizationRequest = Readonly<{
  asset: ProjectAssetReference;
  projectId: string;
  side: 'source' | 'destination';
}>;

export type TransferProjectInput = Readonly<{
  id: string;
  source: ProjectTransferSource;
  destination: ProjectTransferDestination;
  /** Server-verified decision for the acting identity; a falsy result rejects before any write. */
  authorizeAsync: (request: ProjectTransferAuthorizationRequest) => Promise<boolean>;
  /** Server-verified access to each referenced object; project access alone is not sufficient. */
  authorizeAssetAsync: (request: ProjectAssetTransferAuthorizationRequest) => Promise<boolean>;
}>;

export type ProjectTransferResult = Readonly<{
  project: Project;
  outcome: 'created' | 'fast-forwarded' | 'unchanged';
  assets: readonly ProjectAssetReference[];
}>;
