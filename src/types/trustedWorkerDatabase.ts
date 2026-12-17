import type { ApiDatabaseAdapterResolver } from '@ankhorage/api';
import type { DataSourceRegistry, InternalRestApiDefinition } from '@ankhorage/contracts/data';
import type { DbAdapter } from '@ankhorage/contracts/db';

/*** Trusted server-side configuration for the declared database operations a Worker serves. */
export interface TrustedWorkerDatabaseComposition {
  /** Internal REST definitions that contain only operations with a declared database target. */
  readonly apis: readonly InternalRestApiDefinition[];
  readonly dataSources: DataSourceRegistry;
  /** Provider boundary: supplies the configured `DbAdapter` for each declared data source. */
  readonly resolveAdapter: ApiDatabaseAdapterResolver;
}

/*** A configured database adapter with the explicit connection lifecycle of one Worker request. */
export type TrustedWorkerDatabaseAdapter = DbAdapter & Readonly<{ close(): Promise<void> }>;

/*** Portable database operations resolved from an application manifest for Worker materialization. */
export interface WorkerDatabaseApis {
  readonly apis: readonly InternalRestApiDefinition[];
  readonly dataSources: DataSourceRegistry;
}
