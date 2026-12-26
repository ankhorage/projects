import {
  createExclusiveKeyedAsyncCoordinator,
  type ExclusiveKeyedAsyncCoordinator,
  type ExclusiveKeyedAsyncResult,
} from '@ankhorage/utility/concurrency';

import type { SocialManagerScope } from '../../../types/socialManager.js';
import type { SocialManagerPublicationRequest } from '../../../types/socialManagerPublication.js';

import { socialManagerPublicationIdentity } from './socialManagerPublicationIdentity.js';

type DraftCoordinator = ExclusiveKeyedAsyncCoordinator<string, string>;

/***
 * Let publication schedules of one draft overlap each other but never its deletion. Overlapping work
 * is rejected, not queued. This assumes the single writer process of the draft store.
 */
export function createSocialManagerDraftCoordinator() {
  const coordinators = new Map<string, DraftCoordinator>();

  /*** Share one coordinator per scoped draft only while that draft has work in flight. */
  async function runAsync<Result>(
    { tenantId, projectId, environmentId }: SocialManagerScope,
    draftId: string,
    operationAsync: (coordinator: DraftCoordinator) => Promise<ExclusiveKeyedAsyncResult<Result>>,
  ): Promise<ExclusiveKeyedAsyncResult<Result>> {
    const key = JSON.stringify([tenantId, projectId, environmentId, draftId]);
    const coordinator =
      coordinators.get(key) ?? createExclusiveKeyedAsyncCoordinator<string, string>();
    coordinators.set(key, coordinator);
    try {
      return await operationAsync(coordinator);
    } finally {
      if (!coordinator.isExclusiveActive() && !coordinator.hasActiveKeyed()) {
        coordinators.delete(key);
      }
    }
  }

  return {
    runDeletionAsync: <Result>(
      scope: SocialManagerScope,
      draftId: string,
      operationAsync: () => Promise<Result>,
    ) => runAsync(scope, draftId, (coordinator) => coordinator.runExclusive(operationAsync)),
    runScheduleAsync: async <Result>(
      request: SocialManagerPublicationRequest,
      operationAsync: (publicationId: string) => Promise<Result>,
    ): Promise<Result> => {
      const id = socialManagerPublicationIdentity(request);
      const result = await runAsync(request.caller, request.draftId, (coordinator) =>
        coordinator.runKeyed(id, id, () => operationAsync(id)),
      );
      if (!result.ok) throw new Error('Social publication scheduling is busy.');
      return result.value;
    },
  };
}
