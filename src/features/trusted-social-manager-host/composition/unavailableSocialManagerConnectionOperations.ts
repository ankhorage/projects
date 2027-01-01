import type { SocialManagerConnectionOperations } from '../../../types/socialManagerConnection.js';
import { socialManagerConnectionUnavailable } from '../adapters/projectSocialManagerConnection.js';

/*** Keep scoped listing while provider actions fail before any OAuth or revocation effect. */
export function unavailableSocialManagerConnectionOperations(
  operations: SocialManagerConnectionOperations,
): SocialManagerConnectionOperations {
  return Object.fromEntries(
    Object.entries(operations).map(([id, operation]) => [
      id,
      id === 'projects.social.connections.list'
        ? operation
        : { ...operation, handler: () => Promise.resolve(socialManagerConnectionUnavailable()) },
    ]),
  );
}
