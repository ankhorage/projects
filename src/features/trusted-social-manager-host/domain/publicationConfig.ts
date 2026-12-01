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
  if (
    !scope.tenantId ||
    !scope.projectId ||
    !scope.environmentId ||
    caller.tenantId !== scope.tenantId ||
    caller.projectId !== scope.projectId ||
    caller.environmentId !== scope.environmentId
  )
    throw new Error('Social publication scope mismatch.');
}

/*** Narrow the persisted server-owned graph configuration before using it. */
export function readPublicationConfig(
  node: FlowNode,
  scope: SocialManagerScope,
): PublicationConfig {
  const ref = node.config?.publication;
  const value = ref?.kind === 'inline' ? ref.value : undefined;
  if (
    !isRecord(value) ||
    !isRecord(value.caller) ||
    !isRecord(value.target) ||
    typeof value.draftId !== 'string' ||
    typeof value.revision !== 'number' ||
    typeof value.destinationIndex !== 'number' ||
    typeof value.runAt !== 'string' ||
    typeof value.connectionRevision !== 'string'
  )
    throw new Error('Invalid publication graph configuration.');
  const caller = readCaller(value.caller);
  const target = readTarget(value.target);
  const config = {
    caller,
    target,
    draftId: value.draftId,
    revision: value.revision,
    destinationIndex: value.destinationIndex,
    runAt: value.runAt,
    connectionRevision: value.connectionRevision,
  };
  assertCallerScope(scope, config.caller);
  return config;
}

/*** Project the authenticated actor recorded in the server-created graph. */
function readCaller(value: Record<string, unknown>): SocialManagerCaller {
  if (
    typeof value.actorId !== 'string' ||
    !value.actorId.trim() ||
    typeof value.tenantId !== 'string' ||
    typeof value.projectId !== 'string' ||
    typeof value.environmentId !== 'string'
  )
    throw new Error('Invalid publication caller.');
  return {
    actorId: value.actorId,
    tenantId: value.tenantId,
    projectId: value.projectId,
    environmentId: value.environmentId,
  };
}

/*** Project the exact provider-neutral target pinned by the server. */
function readTarget(value: Record<string, unknown>): SocialTargetRef {
  if (
    typeof value.provider !== 'string' ||
    typeof value.accountId !== 'string' ||
    typeof value.accountType !== 'string' ||
    typeof value.destinationId !== 'string' ||
    typeof value.destinationType !== 'string'
  )
    throw new Error('Invalid publication target.');
  return {
    provider: value.provider,
    accountId: value.accountId,
    accountType: value.accountType,
    destinationId: value.destinationId,
    destinationType: value.destinationType,
  };
}

/*** Compare every provider-neutral destination identity component. */
export function sameTarget(left: SocialTargetRef, right: SocialTargetRef): boolean {
  return (
    left.provider === right.provider &&
    left.accountId === right.accountId &&
    left.accountType === right.accountType &&
    left.destinationId === right.destinationId &&
    left.destinationType === right.destinationType
  );
}
