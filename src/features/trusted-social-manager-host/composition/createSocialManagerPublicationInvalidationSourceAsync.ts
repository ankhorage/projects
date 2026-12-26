import type { ApiRequest } from '@ankhorage/api';

import { SOCIAL_MANAGER_PUBLICATION_READ_CAPABILITIES } from '../../../constants/socialManagerPublicationReads.js';
import type { SocialManagerCaller, SocialManagerScope } from '../../../types/socialManager.js';
import type { SocialManagerPublicationInvalidationSource } from '../../../types/socialManagerPublication.js';
import type { createSocialManagerPublicationRuntime } from '../application/createSocialManagerPublicationRuntime.js';
import { isSameSocialManagerCaller } from '../domain/isSameSocialManagerCaller.js';

import { authenticateScopedSocialManagerCallerAsync } from './authenticateScopedSocialManagerCallerAsync.js';
import type { CreateTrustedSocialManagerHostInput } from './createTrustedSocialManagerHost.js';

type PublicationRuntime = Pick<
  ReturnType<typeof createSocialManagerPublicationRuntime>,
  'subscribePublicationCommits'
>;

type Subscriber = Readonly<{ caller: SocialManagerCaller; capabilities: readonly string[] }>;

/***
 * Authorize one subscriber for its committed publications. Authorization is read again for every
 * delivery, so an expired credential or a revoked permission ends notifications.
 */
export async function createSocialManagerPublicationInvalidationSourceAsync(
  input: CreateTrustedSocialManagerHostInput,
  scope: SocialManagerScope,
  runtime: PublicationRuntime,
  request: ApiRequest,
): Promise<SocialManagerPublicationInvalidationSource | undefined> {
  const readSubscriberAsync = () => readPublicationSubscriberAsync(input, scope, request);
  const subscriber = await readSubscriberAsync();
  if (!subscriber) return undefined;
  return {
    subscribe: (listener) => {
      const subscription = new AbortController();
      /*** Deliver only to the owner who still holds a permitted publication projection. */
      const deliverAsync = async (owner: SocialManagerCaller): Promise<void> => {
        if (!isSameSocialManagerCaller(owner, subscriber.caller)) return;
        const current = await readSubscriberAsync();
        if (
          !subscription.signal.aborted &&
          current &&
          isSameSocialManagerCaller(owner, current.caller)
        )
          listener({ capabilities: current.capabilities });
      };
      const unsubscribe = runtime.subscribePublicationCommits((owner) => {
        // A failing listener must not affect Flow or other subscribers.
        void deliverAsync(owner).catch(() => undefined);
      });
      return () => {
        subscription.abort();
        unsubscribe();
      };
    },
  };
}

/*** Resolve the publication projections that this request may currently read; fail closed. */
async function readPublicationSubscriberAsync(
  input: CreateTrustedSocialManagerHostInput,
  scope: SocialManagerScope,
  request: ApiRequest,
): Promise<Subscriber | undefined> {
  try {
    const caller = await authenticateScopedSocialManagerCallerAsync(input, scope, request);
    if (!caller) return undefined;
    const declared = new Set<string>(
      Object.values(input.definition.handlers ?? {}).map((handler) => handler.capability),
    );
    const permitted = await Promise.all(
      SOCIAL_MANAGER_PUBLICATION_READ_CAPABILITIES.filter((id) => declared.has(id)).map(
        async (operationId) =>
          (await input.authorizeCallerAsync({ caller, appId: input.appId, operationId }))
            ? [operationId]
            : [],
      ),
    );
    const capabilities = permitted.flat();
    return capabilities.length > 0 ? { caller, capabilities } : undefined;
  } catch {
    return undefined;
  }
}
