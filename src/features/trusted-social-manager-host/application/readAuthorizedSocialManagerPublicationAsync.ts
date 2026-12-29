import type {
  AuthorizationDecision,
  AuthorizationDecisionRequest,
} from '@ankhorage/contracts/authorization';
import type { FlowRunSnapshot } from '@ankhorage/contracts/flow';

import type { SocialManagerCaller } from '../../../types/socialManager.js';
import { isSameSocialManagerCaller } from '../domain/isSameSocialManagerCaller.js';

import type { createSocialManagerPublicationRuntime } from './createSocialManagerPublicationRuntime.js';
import { readSocialManagerPublicationOwnerAsync } from './readSocialManagerPublicationOwnerAsync.js';

type PublicationRuntime = ReturnType<typeof createSocialManagerPublicationRuntime>;

/*** Authorize the verified actor against the immutable owner and exact Flow run. */
export async function readAuthorizedSocialManagerPublicationAsync(
  input: Readonly<{
    runtime: PublicationRuntime;
    decideAuthorizationAsync?: (
      request: AuthorizationDecisionRequest,
    ) => Promise<AuthorizationDecision>;
  }>,
  caller: SocialManagerCaller,
  runId: string,
  action: 'read' | 'resolve',
): Promise<FlowRunSnapshot | undefined> {
  const run = await input.runtime.runtime.getRunAsync(
    { tenantId: caller.tenantId, projectId: caller.projectId },
    runId,
  );
  if (!run) return undefined;
  const owner = await readSocialManagerPublicationOwnerAsync(input.runtime.runtime, caller, run);
  if (!owner) return undefined;
  if (isSameSocialManagerCaller(owner, caller)) return run;
  if (!input.decideAuthorizationAsync) return undefined;
  try {
    const decision = await input.decideAuthorizationAsync({
      action: `social.publication.${action}`,
      principal: {
        id: caller.actorId,
        attributes: {
          tenantId: caller.tenantId,
          projectId: caller.projectId,
          environmentId: caller.environmentId,
        },
      },
      resource: {
        id: run.id,
        kind: 'social.publication',
        attributes: {
          tenantId: owner.tenantId,
          projectId: owner.projectId,
          environmentId: owner.environmentId,
          ownerActorId: owner.actorId,
          flowId: run.flow.id,
          flowVersion: run.flow.version,
        },
      },
    });
    return decision.effect === 'allow' ? run : undefined;
  } catch {
    return undefined;
  }
}
