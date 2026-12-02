import { resolveAuthorizedTargetAsync } from '@ankhorage/connection';
import type { FlowNode } from '@ankhorage/contracts/flow';
import type { SocialActionCommand, SocialAuthorizationDecision } from '@ankhorage/social';

import type {
  SocialManagerCaller,
  SocialManagerDestination,
} from '../../../types/socialManager.js';
import type {
  SocialManagerPublicationBinding,
  SocialManagerPublicationDependencies,
  SocialManagerPublicationRequest,
} from '../../../types/socialManagerPublication.js';
import {
  assertCallerScope,
  readPublicationConfig,
  sameTarget,
} from '../domain/publicationConfig.js';

/*** Resolve the immutable destination and current authorization before execution or reconciliation. */
export async function resolveCommandAsync(
  input: SocialManagerPublicationDependencies,
  node: FlowNode,
  operationKey: string,
) {
  const config = readPublicationConfig(node, input.scope);
  const destination = await readDestinationAsync(input, config);
  const binding = await requireBindingAsync(input, config.caller, destination);
  if (
    binding.connection.revision !== config.connectionRevision ||
    !sameTarget(binding.target, config.target)
  ) {
    throw new Error('Social publication target or authorization changed after scheduling.');
  }
  const media = await input.resolveMediaAsync(config.caller, destination.mediaIds);
  if (JSON.stringify(media.map((item) => item.mediaId)) !== JSON.stringify(destination.mediaIds))
    throw new Error('Social publication media references are unavailable.');
  const command: SocialActionCommand = {
    operationKey,
    tenantId: config.caller.tenantId,
    actorId: config.caller.actorId,
    target: binding.target,
    action: {
      kind: 'publish',
      ...(destination.text.trim() ? { text: destination.text } : {}),
      ...(destination.link === undefined ? {} : { link: destination.link }),
      media,
    },
  };
  const grant: Extract<SocialAuthorizationDecision, { authorized: true }> = {
    authorized: true,
    operationKey,
    tenantId: command.tenantId,
    actorId: command.actorId,
    target: command.target,
    authorizationRef: binding.connection.authorizationRef,
    scopes: binding.connection.grantedScopes,
  };
  return { command, grant, provider: binding.provider };
}

/*** Revalidate the connection's current exact target and the provider's present publish requirements. */
export async function requireBindingAsync(
  input: SocialManagerPublicationDependencies,
  caller: SocialManagerCaller,
  destination: SocialManagerDestination,
): Promise<SocialManagerPublicationBinding> {
  const binding = await input.resolveBindingAsync(caller, destination);
  if (!binding) throw new Error('Social publication connection is unavailable.');
  assertBinding(caller, destination, binding);
  const { connection, target, provider } = binding;
  const capability = await provider.getCapabilityAsync(target);
  const action = capability?.actions.find((candidate) => candidate.kind === 'publish');
  if (!capability?.enabled || !capability.publishingAllowed || !action)
    throw new Error('Social publication is not currently supported.');
  const eligibility = await resolveAuthorizedTargetAsync(input.discovery, {
    target: {
      tenantId: caller.tenantId,
      projectId: caller.projectId,
      environmentId: caller.environmentId,
      actorId: caller.actorId,
      provider: connection.provider,
      connectionId: connection.connectionId,
      accountId: connection.accountId,
      targetId: destination.targetId,
    },
    operation: 'publish',
    roles: [],
    scopes: action.requiredScopes,
  });
  if (
    !eligibility.granted ||
    !action.requiredScopes.every((scope) => connection.grantedScopes.includes(scope))
  )
    throw new Error('Social publication target is not authorized.');
  return binding;
}

/*** Verify the binding is exactly the current actor, connection, account and destination. */
function assertBinding(
  caller: SocialManagerCaller,
  destination: SocialManagerDestination,
  binding: SocialManagerPublicationBinding,
): void {
  const { connection, target, provider } = binding;
  assertCallerScope(caller, connection);
  if (
    connection.actorId !== caller.actorId ||
    connection.connectionId !== destination.connectionId ||
    connection.accountId !== target.accountId ||
    target.destinationId !== destination.targetId ||
    connection.status !== 'connected' ||
    !connection.authorizationRef ||
    provider.provider !== target.provider ||
    !providerMatches(connection.provider, target.provider)
  )
    throw new Error('Social publication connection does not match the selected destination.');
}

/*** Read a destination from its immutable revision rather than the mutable current draft. */
export async function readDestinationAsync(
  input: SocialManagerPublicationDependencies,
  request: SocialManagerPublicationRequest,
) {
  const draft = await input.drafts.readAsync(request.caller, request.draftId, request.revision);
  const destination = draft?.content.destinations[request.destinationIndex];
  if (!destination)
    throw new Error('Social publication draft revision or destination is unavailable.');
  return destination;
}

/*** Match the four supported delegated authorization families to their Social provider. */
function providerMatches(connection: string, social: string): boolean {
  return (
    (connection === 'facebook-login' && social === 'facebook') ||
    (connection === 'instagram-login' && social === 'instagram') ||
    (connection === 'linkedin' && social === 'linkedin') ||
    (connection === 'pinterest' && social === 'pinterest')
  );
}
