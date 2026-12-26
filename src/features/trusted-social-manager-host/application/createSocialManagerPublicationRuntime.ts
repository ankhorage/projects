import type { FlowNode } from '@ankhorage/contracts/flow';
import {
  createFlowNodeOperationResolver,
  createFlowRuntime,
  type FlowNodeOperation,
  type FlowRuntime,
} from '@ankhorage/flow';
import {
  executeSocialActionAsync,
  type SocialActionCommand,
  type SocialReceipt,
} from '@ankhorage/social';
import type { ExclusiveKeyedAsyncResult } from '@ankhorage/utility/concurrency';

import type { SocialManagerScope } from '../../../types/socialManager.js';
import type {
  SocialManagerLocalSchedule,
  SocialManagerPublicationDependencies,
  SocialManagerPublicationRequest,
} from '../../../types/socialManagerPublication.js';
import { readPublicationConfig, sameTarget } from '../domain/publicationConfig.js';
import { resolveLocalRunAt } from '../domain/resolveLocalRunAt.js';

import { createSocialManagerDraftCoordinator } from './createSocialManagerDraftCoordinator.js';
import { createSocialManagerPublicationCommitFeed } from './createSocialManagerPublicationCommitFeed.js';
import { resolveCommandAsync } from './resolveSocialManagerPublication.js';
import { scheduleSocialManagerPublicationAsync } from './scheduleSocialManagerPublicationAsync.js';

const capabilityId = 'projects.social.publication.execute';
const providerId = '@ankhorage/projects';

type CommitFeed = ReturnType<typeof createSocialManagerPublicationCommitFeed>;

/*** Compose the released Flow engine with one protected Social operation and immutable draft references. */
export function createSocialManagerPublicationRuntime(
  input: SocialManagerPublicationDependencies,
): {
  readonly runtime: FlowRuntime;
  readonly subscribePublicationCommits: CommitFeed['subscribe'];
  readonly resolveLocalRunAt: (
    local: SocialManagerLocalSchedule,
  ) => ReturnType<typeof resolveLocalRunAt>;
  /*** Run a draft deletion only while no publication of that draft is being scheduled. */
  readonly runDraftDeletionAsync: <Result>(
    scope: SocialManagerScope,
    draftId: string,
    operationAsync: () => Promise<Result>,
  ) => Promise<ExclusiveKeyedAsyncResult<Result>>;
  readonly scheduleAsync: (request: SocialManagerPublicationRequest) => Promise<{
    readonly approvalId: string;
    readonly run: Awaited<ReturnType<FlowRuntime['triggerAsync']>>;
  }>;
} {
  const feed = createSocialManagerPublicationCommitFeed(input.flow.store, input.scope);
  const operation = createPublicationOperation(input);
  const coordinator = createSocialManagerDraftCoordinator();
  const runtime = createFlowRuntime({
    ...input.flow,
    store: feed.store,
    nodeRegistry: createFlowNodeOperationResolver({
      capabilityRegistry: {
        getCapability: (node) =>
          node.capability.providerId === providerId && node.capability.capabilityId === capabilityId
            ? {
                id: capabilityId,
                owner: providerId,
                access: ['invoke'],
                binding: { kind: 'action', bindableAs: ['target'] },
              }
            : undefined,
      },
      capabilityResolver: { getExecutor: () => operation },
    }),
  });
  return {
    runtime,
    resolveLocalRunAt: (local: SocialManagerLocalSchedule) =>
      resolveLocalRunAt(local, input.flow.clock?.now() ?? new Date()),
    runDraftDeletionAsync: coordinator.runDeletionAsync,
    scheduleAsync: (request: SocialManagerPublicationRequest) =>
      scheduleSocialManagerPublicationAsync(input, runtime, coordinator, request),
    subscribePublicationCommits: feed.subscribe,
  };
}

/*** Register an externally effective node; no internal operation can bypass the Flow security permit. */
function createPublicationOperation(
  input: SocialManagerPublicationDependencies,
): FlowNodeOperation {
  return {
    effect: {
      kind: 'protected',
      createSecurityOperation: ({ node, effect }) => {
        const { caller } = readPublicationConfig(node, input.scope);
        return {
          actor: {
            id: caller.actorId,
            tenantId: caller.tenantId,
            projectId: caller.projectId,
            environment: caller.environmentId,
          },
          capability: capabilityId,
          operationId: effect.idempotencyKey,
          idempotencyKey: effect.idempotencyKey,
        };
      },
    },
    executeAsync: async ({ node, effect, signal }) => {
      signal.throwIfAborted();
      await requireApprovalAsync(input, node, effect.idempotencyKey);
      const resolved = await resolveCommandAsync(input, node, effect.idempotencyKey);
      signal.throwIfAborted();
      const decision = await executeSocialActionAsync(
        resolved.command,
        {
          authorizeAsync: () => Promise.resolve(resolved.grant),
        },
        input.mediaPreflight,
        resolved.provider,
      );
      if (!decision.dispatched) throw new Error(`Social publication: ${decision.reason}.`);
      return receiptOutput(decision.receipt);
    },
    reconcileAsync: async ({ node, effect }) => {
      const resolved = await resolveCommandAsync(input, node, effect.idempotencyKey);
      const result = await resolved.provider.reconcileAsync(
        resolved.command,
        resolved.grant.authorizationRef,
      );
      if (result.state !== 'found') return 'unknown';
      if (!matchesReceipt(result.receipt, resolved.command, resolved.grant.authorizationRef))
        throw new Error('Social publication receipt does not match the authorized operation.');
      return receiptOutput(result.receipt);
    },
  };
}

/*** Independently bind the approval to the actual durable run before dispatching. */
async function requireApprovalAsync(
  input: SocialManagerPublicationDependencies,
  node: FlowNode,
  operationKey: string,
) {
  const suffix = ':step:publication';
  if (!operationKey.endsWith(suffix))
    throw new Error('Invalid Social publication operation identity.');
  const runId = operationKey.slice(0, -suffix.length);
  const config = readPublicationConfig(node, input.scope);
  const scope = { tenantId: config.caller.tenantId, projectId: config.caller.projectId };
  const run = await input.flow.store.getRunAsync(scope, runId);
  const approval = await input.flow.store.getApprovalAsync(scope, 'social-approval:' + runId);
  if (
    run?.flow.version !== 1 ||
    approval?.runId !== runId ||
    approval.status !== 'approved' ||
    (approval.expiresAt !== undefined &&
      Date.parse(approval.expiresAt) <= (input.flow.clock?.now() ?? new Date()).getTime())
  )
    throw new Error('Social publication has no current exact approval.');
}

/*** Reject a stale or cross-authorization reconciliation receipt. */
function matchesReceipt(
  receipt: SocialReceipt,
  command: SocialActionCommand,
  authorizationRef: string,
): boolean {
  return (
    !!receipt.receiptId &&
    receipt.operationKey === command.operationKey &&
    receipt.actorId === command.actorId &&
    receipt.tenantId === command.tenantId &&
    receipt.authorizationRef === authorizationRef &&
    sameTarget(receipt.target, command.target)
  );
}

/*** Project an authoritative receipt without disclosing its opaque authorization reference. */
function receiptOutput(receipt: SocialReceipt) {
  return {
    output: {
      receipt: {
        kind: 'inline' as const,
        value: {
          receiptId: receipt.receiptId,
          operationKey: receipt.operationKey,
          provider: receipt.target.provider,
          destinationId: receipt.target.destinationId,
          ...(receipt.resourceId === undefined ? {} : { resourceId: receipt.resourceId }),
          ...(receipt.resourceUrl === undefined ? {} : { resourceUrl: receipt.resourceUrl }),
        },
      },
    },
  };
}
