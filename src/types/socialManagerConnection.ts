import type { ApiHandler } from '@ankhorage/api';

export type SocialManagerConnectionOperations = Readonly<
  Record<
    string,
    Readonly<{
      handler: ApiHandler;
      intent: 'action' | 'create' | 'delete' | 'read' | 'update';
      method: 'DELETE' | 'GET' | 'POST';
    }>
  >
>;
