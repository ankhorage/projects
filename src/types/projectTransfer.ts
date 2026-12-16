import type { StorageAdapter } from '@ankhorage/contracts/storage';
import type { StorageReadAdapter } from '@ankhorage/contracts/storage-read';

import type { ProjectRepository } from '../features/projects/ports/ProjectRepository.js';

import type { Project } from './projects.js';

/*** Stable, provider-neutral identity of one app-owned asset referenced by a project. */
export type ProjectAssetReference = Readonly<{ bucket: string; path: string; storageId?: string }>;

/*** The trusted source of a transfer: project persistence plus caller-scoped asset reads. */
export type ProjectTransferSource = Readonly<{
  assets: Pick<StorageReadAdapter, 'read'>;
  repository: ProjectRepository;
}>;

/*** The trusted destination of a transfer: project persistence plus verified asset writes. */
export type ProjectTransferDestination = Readonly<{
  assets: Pick<StorageAdapter & StorageReadAdapter, 'read' | 'upload'>;
  repository: ProjectRepository;
}>;

/*** Which side of a transfer a trusted host is asked to authorize. */
export type ProjectTransferAuthorizationRequest = Readonly<{
  projectId: string;
  side: 'destination' | 'source';
}>;

/** A trusted host authorization decision for one referenced asset on one transfer side. */
export type ProjectAssetTransferAuthorizationRequest = Readonly<{
  asset: ProjectAssetReference;
  projectId: string;
  side: 'destination' | 'source';
}>;

export type TransferProjectInput = Readonly<{
  destination: ProjectTransferDestination;
  id: string;
  source: ProjectTransferSource;
  /** Server-verified access to each referenced object; project access alone is not sufficient. */
  authorizeAssetAsync: (request: ProjectAssetTransferAuthorizationRequest) => Promise<boolean>;
  /** Server-verified decision for the acting identity; a falsy result rejects before any write. */
  authorizeAsync: (request: ProjectTransferAuthorizationRequest) => Promise<boolean>;
}>;

export type ProjectTransferResult = Readonly<{
  assets: readonly ProjectAssetReference[];
  outcome: 'created' | 'fast-forwarded' | 'unchanged';
  project: Project;
}>;
