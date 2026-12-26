import type { FlowRunSnapshot } from '@ankhorage/contracts/flow';

import type { SocialManagerScope } from '../../../types/socialManager.js';
import { readPublicationConfig } from '../domain/publicationConfig.js';

import type { createSocialManagerPublicationRuntime } from './createSocialManagerPublicationRuntime.js';
import { readPublicationNodeAsync } from './readPublicationNodeAsync.js';

type PublicationRuntime = ReturnType<typeof createSocialManagerPublicationRuntime>;

/***
 * Report whether any actor in the authorized project environment has an active publication of one
 * draft. Only the boolean leaves this boundary, never another caller's publication details.
 */
export async function hasActiveSocialManagerPublicationAsync(
  runtime: PublicationRuntime,
  scope: SocialManagerScope,
  draftId: string,
): Promise<boolean> {
  const runs = await runtime.runtime.listRunsAsync({
    tenantId: scope.tenantId,
    projectId: scope.projectId,
  });
  const matches = await Promise.all(
    runs.filter(isActiveRun).map((run) => pinsDraftAsync(runtime, scope, run, draftId)),
  );
  return matches.includes(true);
}

/*** Active Flow runs retain an execution obligation and must be cancelled explicitly. */
function isActiveRun(run: FlowRunSnapshot): boolean {
  return (
    run.flow.id.startsWith('social-') &&
    ['pending', 'running', 'waiting_for_approval'].includes(run.status)
  );
}

/*** Match the draft pinned by one run of this environment. */
async function pinsDraftAsync(
  runtime: PublicationRuntime,
  scope: SocialManagerScope,
  run: FlowRunSnapshot,
  draftId: string,
): Promise<boolean> {
  const node = await readPublicationNodeAsync(runtime, scope, run);
  if (!node) return false;
  try {
    return readPublicationConfig(node, scope).draftId === draftId;
  } catch {
    // Another environment's run, or a configuration that execution rejects and can never dispatch.
    return false;
  }
}
