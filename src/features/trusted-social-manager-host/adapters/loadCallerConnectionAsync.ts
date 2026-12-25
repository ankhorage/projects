import type { SocialManagerCaller } from '../../../types/socialManager.js';

import type { ConnectionFileSystemStore } from './createConnectionFileSystemStoreAsync.js';

/*** Load a connection only when it belongs to the caller selected by authenticated request handling. */
export async function loadCallerConnectionAsync(
  store: ConnectionFileSystemStore,
  caller: SocialManagerCaller,
  connectionId: string | undefined,
) {
  if (!connectionId) return undefined;
  return (await store.listConnectionsAsync(caller)).find(
    (connection) => connection.connectionId === connectionId,
  );
}
