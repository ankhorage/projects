import type { FlowRunSnapshot } from '@ankhorage/contracts/flow';

import type { SocialManagerCaller } from '../../../types/socialManager.js';

import type { createSocialManagerPublicationRuntime } from './createSocialManagerPublicationRuntime.js';

type PublicationRuntime = ReturnType<typeof createSocialManagerPublicationRuntime>;

/***
 * Read Flow's canonical approval availability for the exact revision of an already caller-owned run.
 * Absent when Flow holds no approval for that run.
 */
export async function readSocialManagerApprovalAsync(
  runtime: PublicationRuntime,
  caller: SocialManagerCaller,
  run: FlowRunSnapshot,
) {
  return runtime.runtime.getApprovalAvailabilityAsync({
    scope: { tenantId: caller.tenantId, projectId: caller.projectId },
    flowId: run.flow.id,
    flowVersion: run.flow.version,
    runId: run.id,
    approvalId: `social-approval:${run.id}`,
  });
}
