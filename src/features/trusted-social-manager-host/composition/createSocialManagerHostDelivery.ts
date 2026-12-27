import type { ApiRequest, ComposeAuthorizedApiRuntimeOptions } from '@ankhorage/api';
import { registerAuthorizedFastifyApiAsync } from '@ankhorage/api-fastify';

import {
  SOCIAL_MANAGER_PUBLICATION_INVALIDATION_SUBSCRIPTION_ID,
  SOCIAL_MANAGER_PUBLICATION_READ_CAPABILITIES,
} from '../../../constants/socialManagerPublicationReads.js';
import type { SocialManagerScope } from '../../../types/socialManager.js';

import { createSocialManagerPublicationInvalidationSourceAsync } from './createSocialManagerPublicationInvalidationSourceAsync.js';
import type {
  CreateTrustedSocialManagerHostInput,
  TrustedSocialManagerHost,
} from './createTrustedSocialManagerHost.js';

/***
 * Deliver the composed operations over Fastify. A publication host also registers its invalidation
 * source and enables the SSE transport, but only for a definition that declares a publication read,
 * because the API runtime rejects subscriptions that nobody could be permitted to read.
 */
export function createSocialManagerHostDelivery(
  input: CreateTrustedSocialManagerHostInput,
  scope: SocialManagerScope,
  operationComposition: ComposeAuthorizedApiRuntimeOptions,
): Pick<
  TrustedSocialManagerHost,
  'composition' | 'createPublicationInvalidationSourceAsync' | 'registerFastifyAsync'
> {
  const runtime = input.publication?.runtime;
  const createPublicationInvalidationSourceAsync =
    runtime &&
    ((request: ApiRequest) =>
      createSocialManagerPublicationInvalidationSourceAsync(input, scope, runtime, request));
  const declaresRead = Object.values(input.definition.handlers ?? {}).some(({ capability }) =>
    SOCIAL_MANAGER_PUBLICATION_READ_CAPABILITIES.some((id) => id === capability),
  );
  const subscriptions =
    createPublicationInvalidationSourceAsync && declaresRead
      ? {
          [SOCIAL_MANAGER_PUBLICATION_INVALIDATION_SUBSCRIPTION_ID]:
            createPublicationInvalidationSourceAsync,
        }
      : undefined;
  const composition = { ...operationComposition, ...(subscriptions && { subscriptions }) };
  return {
    composition,
    registerFastifyAsync: (server, options) =>
      registerAuthorizedFastifyApiAsync(server, composition, {
        ...options,
        ...(subscriptions && { subscription: { enabled: true } }),
      }),
    ...(createPublicationInvalidationSourceAsync && { createPublicationInvalidationSourceAsync }),
  };
}
