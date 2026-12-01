import { randomUUID } from 'node:crypto';

import type { ConnectionTargetDiscoveryPort, ManagedConnection } from '@ankhorage/connection';
import { resolveAuthorizedTargetAsync } from '@ankhorage/connection';
import type { FlowDefinition, FlowNode } from '@ankhorage/contracts/flow';
import {
  createFlowNodeOperationResolver,
  createFlowRuntime,
  type FlowNodeOperation,
  type FlowRuntime,
  type FlowRuntimeDependencies,
  type FlowSecurityPort,
} from '@ankhorage/flow';
import {
  executeSocialActionAsync,
  type SocialActionCommand,
  type SocialAuthorizationDecision,
  type SocialMediaPreflightPort,
  type SocialMediaRef,
  type SocialProviderPort,
  type SocialReceipt,
  type SocialTargetRef,
} from '@ankhorage/social';
import { isRecord } from '@ankhorage/utility/object';

import type {
  SocialManagerCaller,
  SocialManagerDestination,
  SocialManagerDraftStore,
  SocialManagerScope,
} from '../../../types/socialManager.js';

const capabilityId = 'projects.social.publication.execute';
const providerId = '@ankhorage/projects';

export interface SocialManagerPublicationBinding {
  readonly connection: ManagedConnection;
  readonly target: SocialTargetRef;
  readonly provider: SocialProviderPort;
}

export interface SocialManagerPublicationDependencies {
  readonly scope: SocialManagerScope;
  readonly drafts: SocialManagerDraftStore;
  readonly flow: Omit<FlowRuntimeDependencies, 'nodeRegistry' | 'security'> & {
    readonly security: FlowSecurityPort;
  };
  readonly discovery: ConnectionTargetDiscoveryPort;
  readonly resolveBindingAsync: (
    caller: SocialManagerCaller,
    destination: SocialManagerDestination,
  ) => Promise<SocialManagerPublicationBinding | undefined>;
  readonly resolveMediaAsync: (
    caller: SocialManagerCaller,
    mediaIds: readonly string[],
  ) => Promise<readonly SocialMediaRef[]>;
  readonly mediaPreflight: SocialMediaPreflightPort;
}

export interface SocialManagerPublicationRequest {
  readonly caller: SocialManagerCaller;
  readonly draftId: string;
  readonly revision: number;
  readonly destinationIndex: number;
  readonly runAt: string;
}

interface PublicationConfig extends SocialManagerPublicationRequest {
  readonly connectionRevision: string;
  readonly target: SocialTargetRef;
}

/*** Compose the released Flow engine with one protected Social operation and immutable draft references. */
export function createSocialManagerPublicationRuntime(input: SocialManagerPublicationDependencies) {
  const operation = createPublicationOperation(input);
  const runtime = createFlowRuntime({
    ...input.flow,
    nodeRegistry: createFlowNodeOperationResolver({
      capabilityRegistry: {
        getCapability: (node) =>
          node.capability.providerId === providerId && node.capability.capabilityId === capabilityId
            ? { id: capabilityId, owner: providerId, access: ['invoke'] }
            : undefined,
      },
      capabilityResolver: { getExecutor: () => operation },
    }),
  });
  return {
    runtime,
    scheduleAsync: (request: SocialManagerPublicationRequest) =>
      scheduleAsync(input, runtime, request),
  };
}

/*** Persist one exact, independently approvable destination run; Flow owns scheduling and execution. */
async function scheduleAsync(
  input: SocialManagerPublicationDependencies,
  runtime: FlowRuntime,
  request: SocialManagerPublicationRequest,
) {
  const { caller, draftId, revision, destinationIndex, runAt } = request;
  assertCallerScope(input.scope, caller);
  if (!Number.isSafeInteger(revision) || revision < 1 ||
      !Number.isSafeInteger(destinationIndex) || destinationIndex < 0 ||
      !Number.isFinite(Date.parse(runAt)) || new Date(runAt).toISOString() !== runAt) {
    throw new Error('Invalid Social Manager publication request.');
  }
  const destination = await readDestinationAsync(input, request);
  const binding = await requireBindingAsync(input, caller, destination);
  const config: PublicationConfig = { caller, draftId, revision, destinationIndex, runAt,
    connectionRevision: binding.connection.revision, target: binding.target };
  const flow = createPublicationDefinition(config);
  const scope = { tenantId: caller.tenantId, projectId: caller.projectId };
  await runtime.createDraftAsync(scope, flow);
  await runtime.publishAsync(scope, flow.id, flow.version);
  const run = await runtime.triggerAsync({ scope, flowId: flow.id, triggerId: 'publish',
    idempotencyKey: flow.id, runAt });
  const approvalId = `social-approval:${run.id}`;
  await runtime.requestApprovalAsync({ scope, approval: {
    id: approvalId, runId: run.id, status: 'pending', requestedBy: caller.actorId,
    requestedAt: new Date().toISOString(),
  } });
  return { run, approvalId };
}

/*** Construct a server-owned graph that pins the approved revision and provider destination. */
function createPublicationDefinition(config: PublicationConfig): FlowDefinition {
  return {
    id: randomUUID(),
    version: 1,
    title: 'Social publication',
    triggers: [{ id: 'publish', kind: 'manual' }],
    edges: [],
    nodes: [{
      id: 'publication',
      capability: { providerId, capabilityId },
      config: { publication: { kind: 'inline', value: {
        caller: { ...config.caller },
        draftId: config.draftId, revision: config.revision, destinationIndex: config.destinationIndex,
        runAt: config.runAt, connectionRevision: config.connectionRevision, target: { ...config.target },
      } } },
      ports: [{ id: 'receipt', direction: 'output' }],
    }],
  };
}

/*** Register an externally effective node; no internal operation can bypass the Flow security permit. */
function createPublicationOperation(input: SocialManagerPublicationDependencies): FlowNodeOperation {
  return {
    effect: {
      kind: 'protected',
      createSecurityOperation: ({ node, effect }) => {
        const { caller } = readPublicationConfig(node, input.scope);
        return {
          actor: { id: caller.actorId, tenantId: caller.tenantId, projectId: caller.projectId,
            environment: caller.environmentId },
          capability: capabilityId,
          operationId: effect.idempotencyKey,
          idempotencyKey: effect.idempotencyKey,
        };
      },
    },
    executeAsync: async ({ node, effect, signal }) => {
      if (signal.aborted) throw new Error('Social publication cancelled.');
      const resolved = await resolveCommandAsync(input, node, effect.idempotencyKey);
      if (signal.aborted) throw new Error('Social publication cancelled.');
      const decision = await executeSocialActionAsync(resolved.command, {
        authorizeAsync: async () => resolved.grant,
      }, input.mediaPreflight, resolved.provider);
      if (!decision.dispatched) throw new Error(`Social publication: ${decision.reason}.`);
      return receiptOutput(decision.receipt);
    },
    reconcileAsync: async ({ node, effect }) => {
      const resolved = await resolveCommandAsync(input, node, effect.idempotencyKey);
      const result = await resolved.provider.reconcileAsync(resolved.command, resolved.grant.authorizationRef);
      if (result.state !== 'found') return 'unknown';
      if (!matchesReceipt(result.receipt, resolved.command, resolved.grant.authorizationRef))
        throw new Error('Social publication receipt does not match the authorized operation.');
      return receiptOutput(result.receipt);
    },
  };
}

/*** Resolve the immutable destination and current authorization before execution or reconciliation. */
async function resolveCommandAsync(input: SocialManagerPublicationDependencies, node: FlowNode, operationKey: string) {
  const config = readPublicationConfig(node, input.scope);
  const destination = await readDestinationAsync(input, config);
  const binding = await requireBindingAsync(input, config.caller, destination);
  if (binding.connection.revision !== config.connectionRevision ||
      !sameTarget(binding.target, config.target)) {
    throw new Error('Social publication target or authorization changed after scheduling.');
  }
  const media = await input.resolveMediaAsync(config.caller, destination.mediaIds);
  if (media.length !== destination.mediaIds.length ||
      media.some((item, index) => item.mediaId !== destination.mediaIds[index]))
    throw new Error('Social publication media references are unavailable.');
  const command: SocialActionCommand = {
    operationKey,
    tenantId: config.caller.tenantId,
    actorId: config.caller.actorId,
    target: binding.target,
    action: { kind: 'publish', ...(destination.text.trim() ? { text: destination.text } : {}),
      ...(destination.link === undefined ? {} : { link: destination.link }), media },
  };
  const grant: Extract<SocialAuthorizationDecision, { authorized: true }> = {
    authorized: true, operationKey, tenantId: command.tenantId, actorId: command.actorId,
    target: command.target, authorizationRef: binding.connection.authorizationRef,
    scopes: binding.connection.grantedScopes,
  };
  return { command, grant, provider: binding.provider };
}

/*** Revalidate the connection's current exact target and the provider's present publish requirements. */
async function requireBindingAsync(input: SocialManagerPublicationDependencies, caller: SocialManagerCaller,
  destination: SocialManagerDestination): Promise<SocialManagerPublicationBinding> {
  const binding = await input.resolveBindingAsync(caller, destination);
  if (!binding) throw new Error('Social publication connection is unavailable.');
  const { connection, target, provider } = binding;
  assertCallerScope(caller, connection);
  if (connection.actorId !== caller.actorId || connection.connectionId !== destination.connectionId ||
      connection.accountId !== target.accountId || target.destinationId !== destination.targetId ||
      connection.status !== 'connected' || !connection.authorizationRef ||
      provider.provider !== target.provider || !providerMatches(connection.provider, target.provider))
    throw new Error('Social publication connection does not match the selected destination.');
  const capability = await provider.getCapabilityAsync(target);
  const action = capability?.actions.find((candidate) => candidate.kind === 'publish');
  if (!capability?.enabled || !capability.publishingAllowed || !action)
    throw new Error('Social publication is not currently supported.');
  const eligibility = await resolveAuthorizedTargetAsync(input.discovery, {
    target: { tenantId: caller.tenantId, projectId: caller.projectId,
      environmentId: caller.environmentId, actorId: caller.actorId, provider: connection.provider,
      connectionId: connection.connectionId, accountId: connection.accountId, targetId: destination.targetId },
    operation: 'publish', roles: [], scopes: action.requiredScopes,
  });
  if (!eligibility.granted || !action.requiredScopes.every((scope) => connection.grantedScopes.includes(scope)))
    throw new Error('Social publication target is not authorized.');
  return binding;
}

/*** Read a destination from its immutable revision rather than the mutable current draft. */
async function readDestinationAsync(input: SocialManagerPublicationDependencies, request: SocialManagerPublicationRequest) {
  const draft = await input.drafts.readAsync(request.caller, request.draftId, request.revision);
  const destination = draft?.content.destinations[request.destinationIndex];
  if (!destination) throw new Error('Social publication draft revision or destination is unavailable.');
  return destination;
}

/*** Match the four supported delegated authorization families to their Social provider. */
function providerMatches(connection: string, social: string): boolean {
  return (connection === 'facebook-login' && social === 'facebook') ||
    (connection === 'instagram-login' && social === 'instagram') ||
    (connection === 'linkedin' && social === 'linkedin') ||
    (connection === 'pinterest' && social === 'pinterest');
}

/*** Reject a cross-scope or incomplete authenticated caller. */
function assertCallerScope(scope: SocialManagerScope, caller: SocialManagerScope): void {
  if (!scope.tenantId || !scope.projectId || !scope.environmentId ||
      caller.tenantId !== scope.tenantId || caller.projectId !== scope.projectId ||
      caller.environmentId !== scope.environmentId) throw new Error('Social publication scope mismatch.');
}

/*** Narrow the persisted server-owned graph configuration before using it. */
function readPublicationConfig(node: FlowNode, scope: SocialManagerScope): PublicationConfig {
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
function sameTarget(left: SocialTargetRef, right: SocialTargetRef): boolean {
  return left.provider === right.provider && left.accountId === right.accountId &&
    left.accountType === right.accountType && left.destinationId === right.destinationId &&
    left.destinationType === right.destinationType;
}

/*** Reject a stale or cross-authorization reconciliation receipt. */
function matchesReceipt(receipt: SocialReceipt, command: SocialActionCommand, authorizationRef: string): boolean {
  return !!receipt.receiptId && receipt.operationKey === command.operationKey &&
    receipt.actorId === command.actorId && receipt.tenantId === command.tenantId &&
    receipt.authorizationRef === authorizationRef && sameTarget(receipt.target, command.target);
}

/*** Project an authoritative receipt without disclosing its opaque authorization reference. */
function receiptOutput(receipt: SocialReceipt) {
  return { output: { receipt: { kind: 'inline' as const, value: {
    receiptId: receipt.receiptId, operationKey: receipt.operationKey,
    provider: receipt.target.provider, destinationId: receipt.target.destinationId,
    ...(receipt.resourceId === undefined ? {} : { resourceId: receipt.resourceId }),
    ...(receipt.resourceUrl === undefined ? {} : { resourceUrl: receipt.resourceUrl }),
  } } } };
}
