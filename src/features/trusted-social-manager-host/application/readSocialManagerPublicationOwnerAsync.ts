import type { FlowRunSnapshot } from '@ankhorage/contracts/flow';
import type { FlowRuntimeStorePort } from '@ankhorage/flow';

import type { SocialManagerCaller, SocialManagerScope } from '../../../types/socialManager.js';
import { readPublicationConfig } from '../domain/publicationConfig.js';

/***
 * Read the caller recorded in a Social publication run's immutable Flow revision. Unrelated runs and
 * runs of another tenant, project, or environment have no owner here.
 */
export async function readSocialManagerPublicationOwnerAsync(
  workflows: Pick<FlowRuntimeStorePort, 'getWorkflowAsync'>,
  scope: SocialManagerScope,
  run: FlowRunSnapshot,
): Promise<SocialManagerCaller | undefined> {
  if (!run.flow.id.startsWith('social-')) return undefined;
  const workflow = await workflows.getWorkflowAsync(
    { tenantId: scope.tenantId, projectId: scope.projectId },
    run.flow.id,
    run.flow.version,
  );
  const node = workflow?.definition.nodes.find((candidate) => candidate.id === 'publication');
  if (!node) return undefined;
  try {
    return readPublicationConfig(node, scope).caller;
  } catch {
    return undefined;
  }
}
