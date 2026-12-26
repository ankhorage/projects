import type { FlowRunSnapshot } from '@ankhorage/contracts/flow';

import type { SocialManagerScope } from '../../../types/socialManager.js';

import type { createSocialManagerPublicationRuntime } from './createSocialManagerPublicationRuntime.js';

/*** Read the publication node from the project-scoped workflow version that one run pinned. */
export async function readPublicationNodeAsync(
  runtime: PublicationRuntime,
  scope: SocialManagerScope,
  run: FlowRunSnapshot,
): Promise<undefined | Workflow['definition']['nodes'][number]> {
  const workflow = await runtime.runtime.getWorkflowAsync(
    { tenantId: scope.tenantId, projectId: scope.projectId },
    run.flow.id,
    run.flow.version,
  );
  return workflow?.definition.nodes.find((candidate) => candidate.id === 'publication');
}

type PublicationRuntime = ReturnType<typeof createSocialManagerPublicationRuntime>;
type Workflow = NonNullable<Awaited<ReturnType<PublicationRuntime['runtime']['getWorkflowAsync']>>>;
