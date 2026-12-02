import type { ApiHandler } from '@ankhorage/api';
import {
  getSocialAnalyticsCapabilitiesAsync,
  retrieveSocialAnalyticsAsync,
  type SocialAnalyticsAdapter,
  type SocialAnalyticsQuery,
  type SocialMediaRef,
  type SocialProviderCapability,
  type SocialTargetRef,
} from '@ankhorage/social';
import { isRecord } from '@ankhorage/utility/object';

import type {
  SocialManagerCaller,
  SocialManagerDestination,
  SocialManagerDraftStore,
} from '../../../types/socialManager.js';
import type { SocialManagerPublicationBinding } from '../../../types/socialManagerPublication.js';

type SocialManagerCapabilityOperation = Readonly<{
  intent: 'create' | 'read';
  method: 'GET' | 'POST';
  handler: ApiHandler;
}>;

type AnalyticsBinding = SocialManagerPublicationBinding &
  Readonly<{ analytics: SocialAnalyticsAdapter }>;

export type SocialManagerCapabilityHostDependencies = Readonly<{
  drafts: SocialManagerDraftStore;
  resolveBindingAsync: (
    caller: SocialManagerCaller,
    destination: SocialManagerDestination,
  ) => Promise<SocialManagerPublicationBinding | undefined>;
  resolveAnalyticsBindingAsync: (
    caller: SocialManagerCaller,
    destination: SocialManagerDestination,
  ) => Promise<AnalyticsBinding | undefined>;
  resolveMediaAsync: (
    caller: SocialManagerCaller,
    mediaIds: readonly string[],
  ) => Promise<readonly SocialMediaRef[]>;
  now: () => string;
}>;

/*** Bind provider capability, content preparation, and analytics reads to immutable caller-owned drafts. */
export function createSocialManagerCapabilityOperations(
  input: SocialManagerCapabilityHostDependencies,
  callerOf: (request: Parameters<ApiHandler>[0]) => SocialManagerCaller | undefined,
): Readonly<Record<string, SocialManagerCapabilityOperation>> {
  return {
    'projects.social.capabilities.read': readOperation((request) =>
      readCapabilityAsync(input, callerOf(request), request.query),
    ),
    'projects.social.content.validate': createOperation((request) =>
      validateContentAsync(input, callerOf(request), request.body),
    ),
    'projects.social.preview.prepare': createOperation((request) =>
      preparePreviewAsync(input, callerOf(request), request.body),
    ),
    'projects.social.analytics.capabilities': readOperation((request) =>
      readAnalyticsCapabilitiesAsync(input, callerOf(request), request.query),
    ),
    'projects.social.analytics.retrieve': createOperation((request) =>
      retrieveAnalyticsAsync(input, callerOf(request), request.body),
    ),
  };
}

/*** Resolve current provider capability for the selected immutable destination. */
async function readCapabilityAsync(
  input: SocialManagerCapabilityHostDependencies,
  caller: SocialManagerCaller | undefined,
  value: unknown,
) {
  const selection = readSelection(value);
  if (!caller || !selection) return invalidResponse();
  const resolved = await resolveDestinationAsync(input, caller, selection);
  if (!resolved) return missingResponse();
  const binding = await input.resolveBindingAsync(caller, resolved.destination);
  if (!binding) return missingResponse();
  const capability = await binding.provider.getCapabilityAsync(binding.target);
  return capability ? { body: capability } : missingResponse();
}

/*** Validate exact draft content against the current provider capability and immutable media references. */
async function validateContentAsync(
  input: SocialManagerCapabilityHostDependencies,
  caller: SocialManagerCaller | undefined,
  value: unknown,
) {
  const selection = readSelection(value);
  if (!caller || !selection) return invalidResponse();
  const resolved = await resolveDestinationAsync(input, caller, selection);
  if (!resolved) return missingResponse();
  const binding = await input.resolveBindingAsync(caller, resolved.destination);
  if (!binding) return missingResponse();
  const capability = await binding.provider.getCapabilityAsync(binding.target);
  if (!capability) return missingResponse();
  const media = await input.resolveMediaAsync(caller, resolved.destination.mediaIds);
  if (media.length !== resolved.destination.mediaIds.length) return missingResponse();
  return { body: validateDestination(capability, resolved.destination, media) };
}

/*** Prepare a redaction-safe exact preview after validating the current destination and immutable media. */
async function preparePreviewAsync(
  input: SocialManagerCapabilityHostDependencies,
  caller: SocialManagerCaller | undefined,
  value: unknown,
) {
  const selection = readSelection(value);
  if (!caller || !selection) return invalidResponse();
  const resolved = await resolveDestinationAsync(input, caller, selection);
  if (!resolved) return missingResponse();
  const binding = await input.resolveBindingAsync(caller, resolved.destination);
  if (!binding) return missingResponse();
  const capability = await binding.provider.getCapabilityAsync(binding.target);
  if (!capability) return missingResponse();
  const media = await input.resolveMediaAsync(caller, resolved.destination.mediaIds);
  if (media.length !== resolved.destination.mediaIds.length) return missingResponse();
  const validation = validateDestination(capability, resolved.destination, media);
  return validation.valid
    ? {
        body: {
          draftId: selection.draftId,
          revision: selection.revision,
          destinationIndex: selection.destinationIndex,
          target: binding.target,
          text: resolved.destination.text,
          ...(resolved.destination.link === undefined ? {} : { link: resolved.destination.link }),
          media,
        },
      }
    : { status: 422, body: validation };
}

/*** Read provider-native metric availability for one authenticated immutable destination. */
async function readAnalyticsCapabilitiesAsync(
  input: SocialManagerCapabilityHostDependencies,
  caller: SocialManagerCaller | undefined,
  value: unknown,
) {
  const analytics = await resolveAnalyticsAsync(input, caller, value);
  if (!analytics) return missingResponse();
  return {
    body: await getSocialAnalyticsCapabilitiesAsync({
      adapter: analytics.binding.analytics,
      query: analytics.query,
    }),
  };
}

/*** Retrieve provider-native observations without converting metrics, units, provenance, or windows. */
async function retrieveAnalyticsAsync(
  input: SocialManagerCapabilityHostDependencies,
  caller: SocialManagerCaller | undefined,
  value: unknown,
) {
  const analytics = await resolveAnalyticsAsync(input, caller, value);
  const maximumAgeMs = isRecord(value) ? value.maximumAgeMs : undefined;
  if (
    !analytics ||
    typeof maximumAgeMs !== 'number' ||
    !Number.isFinite(maximumAgeMs) ||
    maximumAgeMs < 0
  )
    return invalidResponse();
  return {
    body: await retrieveSocialAnalyticsAsync({
      adapter: analytics.binding.analytics,
      query: analytics.query,
      observedAt: input.now(),
      maximumAgeMs,
    }),
  };
}

/*** Resolve exact analytics provenance from trusted caller, binding, and optionally selected published content. */
async function resolveAnalyticsAsync(
  input: SocialManagerCapabilityHostDependencies,
  caller: SocialManagerCaller | undefined,
  value: unknown,
) {
  const selection = readSelection(value);
  const metricIds = readMetricIds(value);
  if (!caller || !selection || !metricIds) return undefined;
  const resolved = await resolveDestinationAsync(input, caller, selection);
  if (!resolved) return undefined;
  const binding = await input.resolveAnalyticsBindingAsync(caller, resolved.destination);
  if (!binding) return undefined;
  const contentId =
    isRecord(value) && typeof value.contentId === 'string' && value.contentId.trim()
      ? value.contentId
      : undefined;
  return {
    binding,
    query: createAnalyticsQuery(caller, binding.target, metricIds, contentId),
  };
}

/*** Derive analytics provenance solely from server-authenticated identity and selected provider target. */
function createAnalyticsQuery(
  caller: SocialManagerCaller,
  target: SocialTargetRef,
  providerMetricIds: readonly string[],
  contentId: string | undefined,
): SocialAnalyticsQuery {
  return {
    provenance: {
      tenantId: caller.tenantId,
      provider: target.provider as SocialAnalyticsQuery['provenance']['provider'],
      accountId: target.accountId,
      targetId: target.destinationId,
      ...(contentId === undefined ? {} : { contentId }),
    },
    providerMetricIds,
  };
}

/*** Read one immutable draft destination selector from either API query values or a JSON body. */
function readSelection(value: unknown) {
  if (!isRecord(value)) return undefined;
  const { draftId, revision, destinationIndex } = value;
  return typeof draftId === 'string' && draftId.trim().length > 0 && typeof revision === 'string'
    ? readStringSelection(draftId, revision, destinationIndex)
    : typeof draftId === 'string' && draftId.trim().length > 0 && typeof revision === 'number'
      ? readNumberSelection(draftId, revision, destinationIndex)
      : undefined;
}

/*** Parse query-string revisions before resolving the durable immutable draft record. */
function readStringSelection(draftId: string, revision: string, destinationIndex: unknown) {
  const parsedRevision = Number(revision);
  const parsedDestinationIndex =
    typeof destinationIndex === 'string' ? Number(destinationIndex) : NaN;
  return readNumberSelection(draftId, parsedRevision, parsedDestinationIndex);
}

/*** Reject malformed revision and destination indexes before storage or provider work. */
function readNumberSelection(draftId: string, revision: number, destinationIndex: unknown) {
  return Number.isSafeInteger(revision) &&
    revision > 0 &&
    typeof destinationIndex === 'number' &&
    Number.isSafeInteger(destinationIndex) &&
    destinationIndex >= 0
    ? { draftId, revision, destinationIndex }
    : undefined;
}

/*** Read nonempty provider metric names from body arrays or repeated HTTP query values. */
function readMetricIds(value: unknown): readonly string[] | undefined {
  if (!isRecord(value)) return undefined;
  const metricIds = value.providerMetricIds;
  const values = Array.isArray(metricIds)
    ? metricIds
    : typeof metricIds === 'string'
      ? metricIds.split(',')
      : undefined;
  const normalized = values?.filter(
    (metricId): metricId is string => typeof metricId === 'string' && metricId.trim().length > 0,
  );
  return normalized && normalized.length > 0 ? normalized : undefined;
}

/*** Read the immutable destination rather than trusting a browser-supplied connection or target identity. */
async function resolveDestinationAsync(
  input: SocialManagerCapabilityHostDependencies,
  caller: SocialManagerCaller,
  selection: Readonly<{ draftId: string; revision: number; destinationIndex: number }>,
) {
  const draft = await input.drafts.readAsync(caller, selection.draftId, selection.revision);
  const destination = draft?.content.destinations[selection.destinationIndex];
  return destination === undefined ? undefined : { destination };
}

/*** Produce deterministic validation failures that identify provider constraints without reflecting credentials. */
function validateDestination(
  capability: SocialProviderCapability,
  destination: SocialManagerDestination,
  media: readonly SocialMediaRef[],
) {
  const errors = [
    ...(!capability.enabled || !capability.publishingAllowed ? ['publishing_unavailable'] : []),
    ...(capability.maxTextLength !== undefined && destination.text.length > capability.maxTextLength
      ? ['text_too_long']
      : []),
    ...(capability.maxMediaItems !== undefined && media.length > capability.maxMediaItems
      ? ['too_many_media_items']
      : []),
    ...contentTypeErrors(capability, destination, media),
    ...mediaCapabilityErrors(capability, media),
  ];
  return errors.length === 0 ? { valid: true as const } : { valid: false as const, errors };
}

/*** Verify that the exact draft's text, link, and media content classes are enabled by this provider target. */
function contentTypeErrors(
  capability: SocialProviderCapability,
  destination: SocialManagerDestination,
  media: readonly SocialMediaRef[],
): readonly string[] {
  const required = [
    ...(destination.text.trim() ? ['text'] : []),
    ...(destination.link === undefined ? [] : ['link']),
    ...media.map((item) => item.kind),
  ];
  return required
    .filter(
      (kind) => !capability.contentTypes.includes(kind as 'text' | 'image' | 'video' | 'link'),
    )
    .map((kind) => `unsupported_${kind}`);
}

/*** Verify provider media kind, MIME type, and immutable byte length constraints. */
function mediaCapabilityErrors(
  capability: SocialProviderCapability,
  media: readonly SocialMediaRef[],
): readonly string[] {
  return media.flatMap((item) => {
    const supported = capability.media.find((candidate) => candidate.kind === item.kind);
    return !supported?.contentTypes.includes(item.contentType)
      ? [`unsupported_${item.kind}_media`]
      : item.byteLength > supported.maxByteLength
        ? [`${item.kind}_media_too_large`]
        : [];
  });
}

/*** Declare a canonical read operation. */
function readOperation(handler: ApiHandler): SocialManagerCapabilityOperation {
  return { intent: 'read', method: 'GET', handler };
}

/*** Declare a canonical creation operation. */
function createOperation(handler: ApiHandler): SocialManagerCapabilityOperation {
  return { intent: 'create', method: 'POST', handler };
}

/*** Return a stable request validation response. */
function invalidResponse() {
  return { status: 400, body: { error: { code: 'invalid_social_capability_request' } } };
}

/*** Do not reveal whether an unresolvable draft, target, binding, or provider capability exists. */
function missingResponse() {
  return { status: 404, body: { error: { code: 'social_destination_not_found' } } };
}
