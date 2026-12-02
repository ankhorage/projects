import type { SocialManagerDraftStore } from '../../../types/socialManager.js';
import {
  type ConnectionFileSystemStore,
  createConnectionFileSystemStoreAsync,
} from '../adapters/createConnectionFileSystemStoreAsync.js';
import { createSocialManagerDraftStoreAsync } from '../adapters/createSocialManagerDraftStoreAsync.js';
import {
  createSocialOperationStoresAsync,
  type SocialOperationStores,
} from '../adapters/createSocialOperationStoresAsync.js';

export type TrustedSocialManagerFileSystemPersistence = Readonly<{
  drafts: SocialManagerDraftStore;
  connection: ConnectionFileSystemStore;
  operations: SocialOperationStores;
}>;

/***
 * Compose the private, single-writer local stores required by a trusted Social Manager host.
 * Credentials remain behind the injected trusted authorization and provider boundaries.
 */
export async function createTrustedSocialManagerFileSystemPersistenceAsync(
  directory: string,
): Promise<TrustedSocialManagerFileSystemPersistence> {
  const [drafts, connection, operations] = await Promise.all([
    createSocialManagerDraftStoreAsync(directory),
    createConnectionFileSystemStoreAsync(directory),
    createSocialOperationStoresAsync(directory),
  ]);
  return { drafts, connection, operations };
}
