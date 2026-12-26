import type { ApiHandler, ApiRequest, ComposeAuthorizedApiRuntimeOptions } from '@ankhorage/api';
import {
  type FastifyInstance,
  registerAuthorizedFastifyApiAsync,
  type RegisterFastifyApiOptions,
} from '@ankhorage/api-fastify';
import type {
  DataOperationIntent,
  DataOperationMethod,
  InternalRestApiDefinition,
} from '@ankhorage/contracts/data';
import { startFlowWorkerAsync } from '@ankhorage/flow/server';
import { isRecord } from '@ankhorage/utility/object';

import { CAPABILITIES } from '../../../capabilities/index.js';
import type {
  SocialManagerCaller,
  SocialManagerDraftStore,
  SocialManagerScope,
} from '../../../types/socialManager.js';
import type {
  SocialManagerPublicationDependencies,
  SocialManagerPublicationInvalidationSource,
} from '../../../types/socialManagerPublication.js';
import {
  createSocialManagerFlowSecurityAsync,
  type CreateSocialManagerFlowSecurityInput,
} from '../adapters/createSocialManagerFlowSecurityAsync.js';
import { createSocialManagerPublicationRuntime } from '../application/createSocialManagerPublicationRuntime.js';
import { listSocialManagerDraftsAsync } from '../application/listSocialManagerDraftsAsync.js';
import { readSocialManagerDraftContent } from '../domain/readSocialManagerDraftContent.js';

import { authenticateScopedSocialManagerCallerAsync } from './authenticateScopedSocialManagerCallerAsync.js';
import {
  createSocialManagerCapabilityOperations,
  type SocialManagerCapabilityHostDependencies,
} from './createSocialManagerCapabilityOperations.js';
import {
  createSocialManagerConnectionOperations,
  type SocialManagerConnectionHostDependencies,
} from './createSocialManagerConnectionOperations.js';
import { createSocialManagerContentOperations } from './createSocialManagerContentOperations.js';
import { createSocialManagerDraftDeletionOperation } from './createSocialManagerDraftDeletionOperation.js';
import {
  createSocialManagerMediaOperations,
  type SocialManagerMediaHostDependencies,
} from './createSocialManagerMediaOperations.js';
import { createSocialManagerPublicationInvalidationSourceAsync } from './createSocialManagerPublicationInvalidationSourceAsync.js';
import {
  createSocialManagerPublicationOperations,
  type SocialManagerPublicationHostDependencies,
} from './createSocialManagerPublicationOperations.js';

export type CreateTrustedSocialManagerHostInput = Readonly<{
  appId: string;
  definition: InternalRestApiDefinition;
  drafts: SocialManagerDraftStore;
  scope: SocialManagerScope;
  capabilities?: SocialManagerCapabilityHostDependencies;
  connection?: SocialManagerConnectionHostDependencies;
  media?: SocialManagerMediaHostDependencies;
  publication?: SocialManagerPublicationHostDependencies;
  authenticateCallerAsync: (request: ApiRequest) => Promise<SocialManagerCaller | undefined>;
  authorizeCallerAsync: (
    input: Readonly<{ appId: string; caller: SocialManagerCaller; operationId: string }>,
  ) => Promise<boolean>;
}>;

export type CreateTrustedSocialManagerHostAsyncInput = Omit<
  CreateTrustedSocialManagerHostInput,
  'publication'
> &
  Readonly<{
    publication: Omit<SocialManagerPublicationDependencies, 'flow'> & {
      readonly flow: Omit<SocialManagerPublicationDependencies['flow'], 'security'>;
      readonly security: Omit<CreateSocialManagerFlowSecurityInput, 'scope' | 'store'> & {
        readonly directory: string;
      };
    };
  }>;

export type TrustedSocialManagerHost = Readonly<{
  composition: ComposeAuthorizedApiRuntimeOptions;
  registerFastifyAsync: (
    server: FastifyInstance,
    options?: RegisterFastifyApiOptions,
  ) => Promise<unknown>;
  /***
   * Authorize one in-process subscriber to its committed publication changes. Present when
   * publication is configured; resolves to `undefined` without a permitted publication projection.
   */
  createPublicationInvalidationSourceAsync?: (
    request: ApiRequest,
  ) => Promise<SocialManagerPublicationInvalidationSource | undefined>;
  startWorkerAsync?: () => Readonly<{ stop: () => Promise<void> }>;
}>;

type SocialManagerHostOperation = Readonly<{
  handler: ApiHandler;
  intent: DataOperationIntent;
  method: DataOperationMethod;
}>;

/***
 * Compose the Social Manager draft operations with authenticated, scoped API delivery.
 * Unimplemented provider or execution operations are not registered or simulated.
 */
export function createTrustedSocialManagerHost(
  input: CreateTrustedSocialManagerHostInput,
): TrustedSocialManagerHost {
  const scope = Object.freeze({ ...input.scope });
  assertHostIdentity(input.appId, scope);
  const callers = new WeakMap<object, SocialManagerCaller>();
  const callerOf = callers.get.bind(callers);
  const operations = {
    ...createDraftOperations(input.drafts, scope, input.publication, callerOf),
    ...createSocialManagerDraftDeletionOperation(input.drafts, scope, input.publication),
    ...createSocialManagerContentOperations(
      input.drafts,
      scope,
      input.publication?.runtime,
      callerOf,
    ),
    ...(input.connection === undefined
      ? {}
      : createSocialManagerConnectionOperations(input.connection, callerOf)),
    ...(input.media === undefined ? {} : createSocialManagerMediaOperations(input.media, callerOf)),
    ...(input.capabilities === undefined
      ? {}
      : createSocialManagerCapabilityOperations(
          input.capabilities,
          callerOf,
          input.publication?.runtime,
        )),
    ...(input.publication === undefined
      ? {}
      : createSocialManagerPublicationOperations(input.publication, callerOf, input.drafts)),
  };
  const composition = createHostComposition(input, scope, operations, callers);
  const runtime = input.publication?.runtime;
  return {
    composition,
    registerFastifyAsync: (server, options) =>
      registerAuthorizedFastifyApiAsync(server, composition, options),
    ...(runtime && {
      createPublicationInvalidationSourceAsync: (request: ApiRequest) =>
        createSocialManagerPublicationInvalidationSourceAsync(input, scope, runtime, request),
    }),
  };
}

/***
 * Compose the canonical durable Flow security port and publication runtime before HTTP delivery.
 * The embedding host supplies its durable store, audit, grant, rate-limit, and secret boundaries.
 */
export async function createTrustedSocialManagerHostAsync(
  input: CreateTrustedSocialManagerHostAsyncInput,
): Promise<TrustedSocialManagerHost> {
  const { publication } = input;
  const security = await createSocialManagerFlowSecurityAsync(publication.security.directory, {
    ...publication.security,
    scope: input.scope,
    store: publication.flow.store,
  });
  const runtime = createSocialManagerPublicationRuntime({
    ...publication,
    flow: { ...publication.flow, security },
  });
  return {
    ...createTrustedSocialManagerHost({ ...input, publication: { runtime } }),
    // The worker is deliberately created from this exact runtime; a second scheduler would
    // break durable publication and approval ownership across the HTTP and worker boundaries.
    startWorkerAsync: () => startFlowWorkerAsync({ runtime: runtime.runtime }),
  };
}

/*** Bind declared API operations to the verified caller and canonical capability catalog. */
function createHostComposition(
  input: CreateTrustedSocialManagerHostInput,
  scope: SocialManagerScope,
  operations: Readonly<Record<string, SocialManagerHostOperation>>,
  callers: WeakMap<object, SocialManagerCaller>,
): ComposeAuthorizedApiRuntimeOptions {
  return {
    definition: input.definition,
    context: { appId: input.appId, projectId: scope.projectId },
    authorizeAsync: async ({ binding, request }) =>
      authorizeAsync(input, scope, binding.operationId, request, callers),
    resolveHandler: ({ binding, declaration, context }) => {
      const capability = CAPABILITIES.find((candidate) => candidate.id === declaration.capability);
      const operation = Object.hasOwn(operations, binding.operationId)
        ? operations[binding.operationId]
        : undefined;
      if (
        !capability ||
        !operation ||
        binding.operationId !== capability.id ||
        binding.operation.intent !== operation.intent ||
        binding.method !== operation.method
      ) {
        return undefined;
      }
      return {
        capability,
        approval: {
          operationId: binding.operationId,
          intent: operation.intent,
          method: operation.method,
          capabilityId: capability.id,
          owner: capability.owner,
          scope: context,
        },
        handler: operation.handler,
      };
    },
  };
}

/*** Reject incomplete server-owned identity before exposing operations. */
function assertHostIdentity(appId: string, scope: SocialManagerScope): void {
  if (
    !appId.trim() ||
    !scope.tenantId.trim() ||
    !scope.projectId.trim() ||
    !scope.environmentId.trim()
  ) {
    throw new Error('Social Manager host identity is incomplete.');
  }
}

/*** Authorize the real caller before exposing any draft state or mutation. */
async function authorizeAsync(
  input: CreateTrustedSocialManagerHostInput,
  scope: SocialManagerScope,
  operationId: string,
  request: ApiRequest,
  callers: WeakMap<object, SocialManagerCaller>,
): Promise<boolean> {
  try {
    const caller = await authenticateScopedSocialManagerCallerAsync(input, scope, request);
    const authorized =
      caller !== undefined &&
      (await input.authorizeCallerAsync({ caller, appId: input.appId, operationId }));
    if (authorized) callers.set(request, caller);
    return authorized;
  } catch {
    return false;
  }
}

/*** Bind only the implemented draft operations to the trusted project scope. */
function createDraftOperations(
  drafts: SocialManagerDraftStore,
  scope: SocialManagerScope,
  publication: SocialManagerPublicationHostDependencies | undefined,
  callerOf: (request: ApiRequest) => SocialManagerCaller | undefined,
): Readonly<Record<string, SocialManagerHostOperation>> {
  return {
    'projects.social.drafts.create': {
      intent: 'create',
      method: 'POST',
      handler: async (request) => {
        const content = readSocialManagerDraftContent(request.body);
        return content
          ? { status: 201, body: await drafts.createAsync(scope, content) }
          : invalidResponse();
      },
    },
    'projects.social.drafts.list': {
      intent: 'read',
      method: 'GET',
      handler: async (request) => ({
        body: await listSocialManagerDraftsAsync(
          drafts,
          scope,
          publication?.runtime,
          callerOf(request),
        ),
      }),
    },
    'projects.social.drafts.read': {
      intent: 'read',
      method: 'GET',
      handler: async (request) => {
        const id = request.params.draftId;
        if (!id) return invalidResponse();
        const draft = await drafts.readAsync(scope, id);
        return draft ? { body: draft } : missingResponse();
      },
    },
    'projects.social.drafts.update': {
      intent: 'update',
      method: 'PATCH',
      handler: async (request) => updateDraftAsync(drafts, scope, request),
    },
  };
}

/*** Apply an optimistic revision check; edits never mutate already approved content revisions. */
async function updateDraftAsync(
  drafts: SocialManagerDraftStore,
  scope: SocialManagerScope,
  request: ApiRequest,
) {
  const id = request.params.draftId;
  const { body } = request;
  if (
    !id ||
    !isRecord(body) ||
    typeof body.expectedRevision !== 'number' ||
    !Number.isSafeInteger(body.expectedRevision) ||
    body.expectedRevision < 1
  ) {
    return invalidResponse();
  }
  const content = readSocialManagerDraftContent(body.content);
  if (!content) return invalidResponse();
  const result = await drafts.updateAsync(scope, id, body.expectedRevision, content);
  if (result.status === 'updated') return { body: result.draft };
  return result.status === 'not-found'
    ? missingResponse()
    : { status: 409, body: { error: { code: 'draft_revision_conflict' } } };
}

/*** Return a stable validation error without echoing untrusted input. */
function invalidResponse() {
  return { status: 400, body: { error: { code: 'invalid_draft' } } };
}

/*** Do not distinguish an absent draft from one outside the authorized scope. */
function missingResponse() {
  return { status: 404, body: { error: { code: 'draft_not_found' } } };
}
