import type {
  SocialManagerDraftStore,
  SocialManagerMediaStore,
} from '../../../types/socialManager.js';
import {
  type ConnectionFileSystemStore,
  createConnectionFileSystemStoreAsync,
} from '../adapters/createConnectionFileSystemStoreAsync.js';
import { createSocialManagerDraftStoreAsync } from '../adapters/createSocialManagerDraftStoreAsync.js';
import { createSocialManagerMediaStoreAsync } from '../adapters/createSocialManagerMediaStoreAsync.js';
import {
  createSocialOperationStoresAsync,
  type SocialOperationStores,
} from '../adapters/createSocialOperationStoresAsync.js';

export type TrustedSocialManagerFileSystemPersistence = Readonly<{
  drafts: SocialManagerDraftStore;
  media: SocialManagerMediaStore;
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
  const [drafts, media, connection, operations] = await Promise.all([
    createSocialManagerDraftStoreAsync(directory),
    createSocialManagerMediaStoreAsync(directory),
    createConnectionFileSystemStoreAsync(directory),
    createSocialOperationStoresAsync(directory),
  ]);
  return { drafts, media, connection, operations };
}
