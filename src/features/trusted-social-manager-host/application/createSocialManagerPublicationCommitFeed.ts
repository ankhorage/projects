import type { FlowRuntimeStorePort } from '@ankhorage/flow';

import type { SocialManagerCaller, SocialManagerScope } from '../../../types/socialManager.js';

import { readSocialManagerPublicationOwnerAsync } from './readSocialManagerPublicationOwnerAsync.js';

type CommitListener = (owner: SocialManagerCaller) => void;
type ResourceScope = Parameters<FlowRuntimeStorePort['getRunAsync']>[0];

/***
 * Decorate the Flow runtime store so every committed run or approval change of a Social publication
 * names its owner to the subscribers. Flow remains the only holder of publication state.
 */
export function createSocialManagerPublicationCommitFeed(
  store: FlowRuntimeStorePort,
  environment: SocialManagerScope,
): {
  readonly store: FlowRuntimeStorePort;
  readonly subscribe: (listener: CommitListener) => () => void;
} {
  const listeners = new Set<{ readonly listener: CommitListener }>();
  /*** Name the owner only when the committed run is a publication of this host's exact scope. */
  const notifyAsync = async (scope: ResourceScope, runId: string): Promise<void> => {
    if (scope.tenantId !== environment.tenantId || scope.projectId !== environment.projectId)
      return;
    const run = await store.getRunAsync(scope, runId);
    const owner = run && (await readSocialManagerPublicationOwnerAsync(store, environment, run));
    if (owner) for (const { listener } of listeners) listener(owner);
  };
  return {
    subscribe: (listener) => {
      const subscription = { listener };
      listeners.add(subscription);
      return () => {
        listeners.delete(subscription);
      };
    },
    store: observeCommits(store, (scope, runId) => {
      // The owner is resolved after the commit, without delaying or failing the Flow transition.
      if (listeners.size > 0) void notifyAsync(scope, runId).catch(() => undefined);
    }),
  };
}

/*** Pass every call through; a rejected, replayed, or failed write announces nothing. */
function observeCommits(
  store: FlowRuntimeStorePort,
  announce: (scope: ResourceScope, runId: string) => void,
): FlowRuntimeStorePort {
  return {
    createDraftAsync: (scope, definition) => store.createDraftAsync(scope, definition),
    getApprovalAsync: (scope, approvalId) => store.getApprovalAsync(scope, approvalId),
    getRunAsync: (scope, runId) => store.getRunAsync(scope, runId),
    getWorkflowAsync: (scope, flowId, version) => store.getWorkflowAsync(scope, flowId, version),
    listPendingRunsAsync: () => store.listPendingRunsAsync(),
    listRunsAsync: (scope, flowId) => store.listRunsAsync(scope, flowId),
    listWorkflowRevisionsAsync: (scope, flowId) => store.listWorkflowRevisionsAsync(scope, flowId),
    publishAsync: (scope, flowId, version, publishedAt) =>
      store.publishAsync(scope, flowId, version, publishedAt),
    readEventsAsync: (scope, afterId, runId) => store.readEventsAsync(scope, afterId, runId),
    resolveApprovalAsync: async (input) => {
      const approval = await store.resolveApprovalAsync(input);
      if (approval) announce(input.scope, approval.runId);
      return approval;
    },
    saveApprovalAsync: async (scope, approval) => {
      await store.saveApprovalAsync(scope, approval);
      announce(scope, approval.runId);
    },
    saveRunAsync: async (scope, run, idempotencyKey) => {
      const saved = await store.saveRunAsync(scope, run, idempotencyKey);
      // An idempotent replay returns the original run and commits nothing.
      if (saved.id === run.id) announce(scope, saved.id);
      return saved;
    },
    transitionRunAsync: async (input) => {
      const transitioned = await store.transitionRunAsync(input);
      if (transitioned) announce(input.scope, input.run.id);
      return transitioned;
    },
  };
}
