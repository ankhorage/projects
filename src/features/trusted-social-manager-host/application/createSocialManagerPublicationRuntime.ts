import { createHash } from 'node:crypto';

import type { FlowDefinition, FlowNode } from '@ankhorage/contracts/flow';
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
import { createKeyedAsyncMutex } from '@ankhorage/utility/concurrency';

import type {
  SocialManagerPublicationDependencies,
  SocialManagerPublicationRequest,
} from '../../../types/socialManagerPublication.js';
import {
  assertCallerScope,
  type PublicationConfig,
  readPublicationConfig,
  sameTarget,
} from '../domain/publicationConfig.js';
import {
  readDestinationAsync,
  requireBindingAsync,
  resolveCommandAsync,
} from './resolveSocialManagerPublication.js';

const capabilityId = 'projects.social.publication.execute';
const providerId = '@ankhorage/projects';

/*** Compose the released Flow engine with one protected Social operation and immutable draft references. */
export function createSocialManagerPublicationRuntime(
  input: SocialManagerPublicationDependencies,
): {
  readonly runtime: FlowRuntime;
  readonly scheduleAsync: (request: SocialManagerPublicationRequest) => Promise<{
    readonly run: Awaited<ReturnType<FlowRuntime['triggerAsync']>>;
    readonly approvalId: string;
  }>;
} {
  const operation = createPublicationOperation(input);
  const mutex = createKeyedAsyncMutex<string>();
  const runtime = createFlowRuntime({
    ...input.flow,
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
    scheduleAsync: (request: SocialManagerPublicationRequest) =>
      mutex.run(publicationId(request), () => scheduleAsync(input, runtime, request)),
  };
}

/*** Persist one exact, independently approvable destination run; Flow owns scheduling and execution. */
async function scheduleAsync(
  input: SocialManagerPublicationDependencies,
  runtime: FlowRuntime,
  request: SocialManagerPublicationRequest,
) {
  const scope = { tenantId: request.caller.tenantId, projectId: request.caller.projectId };
  const id = publicationId(request);
  const existing = await runtime.getWorkflowAsync(scope, id, 1);
  const scheduledRequest = {
    ...request,
    runAt: request.runAt ?? existingRunAt(existing, input.scope) ?? currentTime(input),
  };
  const { caller, draftId, revision, destinationIndex, runAt } = scheduledRequest;
  assertCallerScope(input.scope, caller);
  assertScheduleInput(scheduledRequest);
  const destination = await readDestinationAsync(input, scheduledRequest);
  const binding = await requireBindingAsync(input, caller, destination);
  const config: PublicationConfig = {
    caller,
    draftId,
    revision,
    destinationIndex,
    runAt,
    connectionRevision: binding.connection.revision,
    target: binding.target,
  };
  const flow = createPublicationDefinition(config, id);
  if (!existing) await runtime.createDraftAsync(scope, flow);
  else if (JSON.stringify(existing.definition) !== JSON.stringify(flow))
    throw new Error('Social publication configuration changed.');
  if (!existing?.publishedAt) await runtime.publishAsync(scope, flow.id, flow.version);
  const run = await runtime.triggerAsync({
    scope,
    flowId: flow.id,
    triggerId: 'publish',
    idempotencyKey: flow.id,
    runAt,
  });
  const approvalId = await ensureApprovalAsync(input, runtime, scheduledRequest, run.id);
  return { run, approvalId };
}

/*** Reuse the original immediate-run timestamp so an identical retry retains its immutable Flow definition. */
function existingRunAt(
  existing: Awaited<ReturnType<FlowRuntime['getWorkflowAsync']>>,
  scope: SocialManagerPublicationDependencies['scope'],
): string | undefined {
  const node = existing?.definition.nodes.find((candidate) => candidate.id === 'publication');
  return node === undefined ? undefined : readPublicationConfig(node, scope).runAt;
}

/*** Read the single clock boundary used when an immediate publication first becomes a scheduled Flow run. */
function currentTime(input: SocialManagerPublicationDependencies): string {
  return (input.flow.clock?.now() ?? new Date()).toISOString();
}

/*** Create a pending approval only once, without resetting a previously resolved decision. */
async function ensureApprovalAsync(
  input: SocialManagerPublicationDependencies,
  runtime: FlowRuntime,
  request: SocialManagerPublicationRequest,
  runId: string,
): Promise<string> {
  const { caller } = request;
  const scope = { tenantId: caller.tenantId, projectId: caller.projectId };
  const approvalId = `social-approval:${runId}`;
  if (!(await input.flow.store.getApprovalAsync(scope, approvalId)))
    await runtime.requestApprovalAsync({
      scope,
      approval: {
        id: approvalId,
        runId,
        status: 'pending',
        requestedBy: caller.actorId,
        requestedAt: (input.flow.clock?.now() ?? new Date()).toISOString(),
      },
    });

  return approvalId;
}

/*** Validate one exact destination revision and canonical UTC instant. */
function assertScheduleInput(request: SocialManagerPublicationRequest): void {
  const { caller, revision, destinationIndex, runAt } = request;
  if (!caller.actorId.trim()) throw new Error('Social publication requires a caller.');
  if (
    !Number.isSafeInteger(revision) ||
    revision < 1 ||
    !Number.isSafeInteger(destinationIndex) ||
    destinationIndex < 0 ||
    (runAt !== undefined &&
      (!Number.isFinite(Date.parse(runAt)) || new Date(runAt).toISOString() !== runAt))
  ) {
    throw new Error('Invalid Social Manager publication request.');
  }
}

/*** Derive a stable intent identity so a repeated schedule request cannot create another run. */
function publicationId(request: SocialManagerPublicationRequest): string {
  const { caller, draftId, revision, destinationIndex, runAt } = request;
  return (
    'social-' +
    createHash('sha256')
      .update(
        JSON.stringify([
          caller.tenantId,
          caller.projectId,
          caller.environmentId,
          caller.actorId,
          draftId,
          revision,
          destinationIndex,
          runAt ?? null,
        ]),
      )
      .digest('hex')
  );
}

/*** Construct a server-owned graph that pins the approved revision and provider destination. */
function createPublicationDefinition(config: PublicationConfig, id: string): FlowDefinition {
  return {
    id,
    version: 1,
    title: 'Social publication',
    triggers: [{ id: 'publish', kind: 'manual' }],
    edges: [],
    nodes: [
      {
        id: 'publication',
        capability: { providerId, capabilityId },
        config: {
          publication: {
            kind: 'inline',
            value: {
              caller: { ...config.caller },
              draftId: config.draftId,
              revision: config.revision,
              destinationIndex: config.destinationIndex,
              runAt: config.runAt,
              connectionRevision: config.connectionRevision,
              target: { ...config.target },
            },
          },
        },
        ports: [{ id: 'receipt', direction: 'output' }],
      },
    ],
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
    run?.flow.id !== publicationId(config) ||
    run.flow.version !== 1 ||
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
