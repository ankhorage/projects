import type { FlowDefinition } from '@ankhorage/contracts/flow';
import type { FlowRuntime } from '@ankhorage/flow';

import type {
  SocialManagerPublicationDependencies,
  SocialManagerPublicationRequest,
} from '../../../types/socialManagerPublication.js';
import {
  assertCallerScope,
  type PublicationConfig,
  readPublicationConfig,
} from '../domain/publicationConfig.js';

import type { createSocialManagerDraftCoordinator } from './createSocialManagerDraftCoordinator.js';
import { readDestinationAsync, requireBindingAsync } from './resolveSocialManagerPublication.js';

const capabilityId = 'projects.social.publication.execute';
const providerId = '@ankhorage/projects';

/*** Persist one exact, independently approvable destination run; Flow owns scheduling and execution. */
export async function scheduleSocialManagerPublicationAsync(
  input: SocialManagerPublicationDependencies,
  runtime: FlowRuntime,
  coordinator: ReturnType<typeof createSocialManagerDraftCoordinator>,
  request: SocialManagerPublicationRequest,
): Promise<{
  readonly approvalId: string;
  readonly run: Awaited<ReturnType<FlowRuntime['triggerAsync']>>;
}> {
  return coordinator.runScheduleAsync(request, async (id) => {
    const scope = { tenantId: request.caller.tenantId, projectId: request.caller.projectId };
    const existing = await runtime.getWorkflowAsync(scope, id, 1);
    const scheduledRequest = {
      ...request,
      runAt: request.runAt ?? existingRunAt(existing, input.scope) ?? currentTime(input),
    };
    const { caller, draftId, revision, destinationIndex, runAt } = scheduledRequest;
    assertCallerScope(input.scope, caller);
    assertScheduleInput(scheduledRequest);
    // A pinned revision stays readable for history, so the tombstone is checked on the current draft.
    if (!(await input.drafts.readAsync(caller, draftId)))
      throw new Error('Social publication draft is unavailable.');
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
  });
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
        requestedAt: currentTime(input),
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
  )
    throw new Error('Invalid Social Manager publication request.');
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
        ports: [{ direction: 'output', id: 'receipt' }],
      },
    ],
  };
}
