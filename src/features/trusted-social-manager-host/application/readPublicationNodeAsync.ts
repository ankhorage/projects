import type { FlowRunSnapshot } from '@ankhorage/contracts/flow';

import type { SocialManagerCaller } from '../../../types/socialManager.js';

import type { createSocialManagerPublicationRuntime } from './createSocialManagerPublicationRuntime.js';

/*** Read the publication node from the caller-scoped workflow version that one run pinned. */
export async function readPublicationNodeAsync(
  runtime: PublicationRuntime,
  caller: SocialManagerCaller,
  run: FlowRunSnapshot,
): Promise<undefined | Workflow['definition']['nodes'][number]> {
  const workflow = await runtime.runtime.getWorkflowAsync(
    { tenantId: caller.tenantId, projectId: caller.projectId },
    run.flow.id,
    run.flow.version,
  );
  return workflow?.definition.nodes.find((candidate) => candidate.id === 'publication');
}

type PublicationRuntime = ReturnType<typeof createSocialManagerPublicationRuntime>;
type Workflow = NonNullable<Awaited<ReturnType<PublicationRuntime['runtime']['getWorkflowAsync']>>>;
