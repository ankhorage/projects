import type { DelegatedAuthorizationDependencies } from '@ankhorage/connection';

import type {
  SocialManagerAuthorizationProvenance,
  SocialManagerConnectionRecord,
} from '../../../types/socialManager.js';

/*** Record the host's provenance on every connection saved through the returned dependencies. */
export function recordSocialManagerConnectionProvenance(
  authorization: DelegatedAuthorizationDependencies,
  authorizationProvenance: SocialManagerAuthorizationProvenance,
): DelegatedAuthorizationDependencies {
  const { repository } = authorization;
  return {
    ...authorization,
    repository: {
      ...repository,
      saveConnectionAsync: (connection, expectedRevision) => {
        const record: SocialManagerConnectionRecord = { ...connection, authorizationProvenance };
        return repository.saveConnectionAsync(record, expectedRevision);
      },
    },
  };
}
