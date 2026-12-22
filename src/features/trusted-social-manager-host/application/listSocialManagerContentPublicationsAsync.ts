import type { FlowRunSnapshot } from '@ankhorage/contracts/flow';
import { isRecord } from '@ankhorage/utility/object';

import type { SocialManagerCaller, SocialManagerDraftStore } from '../../../types/socialManager.js';
import { readPublicationConfig } from '../domain/publicationConfig.js';

import type { createSocialManagerPublicationRuntime } from './createSocialManagerPublicationRuntime.js';

type PublicationRuntime = ReturnType<typeof createSocialManagerPublicationRuntime>;

export type SocialManagerContentPublication = Readonly<{
  channel: string;
  connectionId: string;
  destination: string;
  destinationIndex: number;
  draftId: string;
  mediaIds: readonly string[];
  plannedAt: string;
  provider: string;
  revision: number;
  runId: string;
  status: string;
  title: string;
  receipt?: Readonly<Record<string, unknown>>;
}>;

/*** List caller-owned publications with the exact immutable draft revision each run pinned. */
export async function listSocialManagerContentPublicationsAsync(
  runtime: PublicationRuntime,
  caller: SocialManagerCaller,
  drafts: SocialManagerDraftStore,
): Promise<readonly SocialManagerContentPublication[]> {
  const scope = { tenantId: caller.tenantId, projectId: caller.projectId };
  const runs = await runtime.runtime.listRunsAsync(scope);
  const projections = await Promise.all(
    runs.map((run) => contentPublicationOfAsync(runtime, caller, drafts, run)),
  );
  return projections.filter(
    (projection): projection is SocialManagerContentPublication => projection !== undefined,
  );
}

/*** Read one Social run only when its workflow config is owned by the authenticated caller. */
async function contentPublicationOfAsync(
  runtime: PublicationRuntime,
  caller: SocialManagerCaller,
  drafts: SocialManagerDraftStore,
  run: FlowRunSnapshot,
): Promise<SocialManagerContentPublication | undefined> {
  if (!run.flow.id.startsWith('social-')) return undefined;
  const workflow = await runtime.runtime.getWorkflowAsync(
    { tenantId: caller.tenantId, projectId: caller.projectId },
    run.flow.id,
    run.flow.version,
  );
  const node = workflow?.definition.nodes.find((candidate) => candidate.id === 'publication');
  if (!node) return undefined;
  try {
    const config = readPublicationConfig(node, caller);
    if (!sameCaller(config.caller, caller)) return undefined;
    const draft = await drafts.readAsync(caller, config.draftId, config.revision);
    const destination = draft?.content.destinations[config.destinationIndex];
    if (!draft || !destination) return undefined;
    const receipt = receiptOf(run);
    return {
      runId: run.id,
      draftId: draft.id,
      revision: draft.revision,
      title: draft.content.title,
      mediaIds: [...draft.content.mediaIds, ...destination.mediaIds],
      connectionId: destination.connectionId,
      provider: config.target.provider,
      channel: config.target.destinationType,
      destination: config.target.destinationId,
      destinationIndex: config.destinationIndex,
      plannedAt: config.runAt,
      status: run.status,
      ...(receipt === undefined ? {} : { receipt }),
    };
  } catch {
    return undefined;
  }
}

/*** Compare the complete caller scope before projecting a durable publication reference. */
function sameCaller(left: SocialManagerCaller, right: SocialManagerCaller): boolean {
  return (
    left.actorId === right.actorId &&
    left.tenantId === right.tenantId &&
    left.projectId === right.projectId &&
    left.environmentId === right.environmentId
  );
}

/*** Reuse only the canonical redacted receipt emitted by the protected publication operation. */
function receiptOf(run: FlowRunSnapshot): Readonly<Record<string, unknown>> | undefined {
  const value = run.steps.find((step) => step.nodeId === 'publication')?.output?.receipt;
  return value?.kind === 'inline' && isRecord(value.value) ? value.value : undefined;
}
