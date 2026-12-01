import type { FlowNode } from '@ankhorage/contracts/flow';
import type { SocialTargetRef } from '@ankhorage/social';
import { isRecord } from '@ankhorage/utility/object';
import type { SocialManagerCaller, SocialManagerScope } from '../../../types/socialManager.js';

export interface PublicationConfig {
  readonly caller: SocialManagerCaller;
  readonly draftId: string;
  readonly revision: number;
  readonly destinationIndex: number;
  readonly runAt: string;
  readonly connectionRevision: string;
  readonly target: SocialTargetRef;
}

/*** Reject a cross-scope or incomplete authenticated caller. */
export function assertCallerScope(scope: SocialManagerScope, caller: SocialManagerScope): void {
  if (!scope.tenantId || !scope.projectId || !scope.environmentId ||
      caller.tenantId !== scope.tenantId || caller.projectId !== scope.projectId ||
      caller.environmentId !== scope.environmentId) throw new Error('Social publication scope mismatch.');
}

/*** Narrow the persisted server-owned graph configuration before using it. */
export function readPublicationConfig(node: FlowNode, scope: SocialManagerScope): PublicationConfig {
  const ref = node.config?.publication;
  const value = ref?.kind === 'inline' ? ref.value : undefined;
  if (!isRecord(value) || !isRecord(value.caller) || !isRecord(value.target) ||
      typeof value.draftId !== 'string' || typeof value.revision !== 'number' ||
      typeof value.destinationIndex !== 'number' || typeof value.runAt !== 'string' ||
      typeof value.connectionRevision !== 'string') throw new Error('Invalid publication graph configuration.');
  const caller = value.caller;
  const target = value.target;
  if (typeof caller.actorId !== 'string' || !caller.actorId ||
      typeof caller.tenantId !== 'string' || typeof caller.projectId !== 'string' ||
      typeof caller.environmentId !== 'string' ||
      typeof target.provider !== 'string' || typeof target.accountId !== 'string' ||
      typeof target.accountType !== 'string' || typeof target.destinationId !== 'string' ||
      typeof target.destinationType !== 'string') throw new Error('Invalid publication graph identity.');
  const config = { caller: { actorId: caller.actorId, tenantId: caller.tenantId,
      projectId: caller.projectId, environmentId: caller.environmentId },
    target: { provider: target.provider, accountId: target.accountId, accountType: target.accountType,
      destinationId: target.destinationId, destinationType: target.destinationType },
    draftId: value.draftId, revision: value.revision, destinationIndex: value.destinationIndex,
    runAt: value.runAt, connectionRevision: value.connectionRevision };
  assertCallerScope(scope, config.caller);
  return config;
}

/*** Compare every provider-neutral destination identity component. */
export function sameTarget(left: SocialTargetRef, right: SocialTargetRef): boolean {
  return left.provider === right.provider && left.accountId === right.accountId &&
    left.accountType === right.accountType && left.destinationId === right.destinationId &&
    left.destinationType === right.destinationType;
}

