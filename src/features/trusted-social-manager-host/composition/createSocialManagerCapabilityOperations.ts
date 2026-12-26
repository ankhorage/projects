import type { ApiHandler } from '@ankhorage/api';
import {
  getSocialAnalyticsCapabilitiesAsync,
  retrieveSocialAnalyticsAsync,
  type SocialAnalyticsQuery,
  type SocialMediaRef,
  type SocialProviderCapability,
} from '@ankhorage/social';
import { isRecord } from '@ankhorage/utility/object';

import type {
  SocialManagerCaller,
  SocialManagerDestination,
  SocialManagerDraftStore,
} from '../../../types/socialManager.js';
import type { SocialManagerAnalyticsBinding } from '../../../types/socialManagerAnalytics.js';
import type { SocialManagerPublicationBinding } from '../../../types/socialManagerPublication.js';
import type { createSocialManagerPublicationRuntime } from '../application/createSocialManagerPublicationRuntime.js';
import { createAnalyticsQuery } from '../domain/createAnalyticsQuery.js';
import { readSocialManagerAnalyticsSelection } from '../domain/readSocialManagerAnalyticsSelection.js';
import { readSocialManagerAnalyticsWindow } from '../domain/readSocialManagerAnalyticsWindow.js';
import { readSocialManagerDraftSelection } from '../domain/readSocialManagerDraftSelection.js';

import { resolveSocialManagerAnalyticsSelectionAsync } from './resolveSocialManagerAnalyticsSelectionAsync.js';
import { resolveSocialManagerDraftDestinationAsync } from './resolveSocialManagerDraftDestinationAsync.js';

type SocialManagerCapabilityOperation = Readonly<{
  handler: ApiHandler;
  intent: 'create' | 'read';
  method: 'GET' | 'POST';
}>;

type PublicationRuntime = ReturnType<typeof createSocialManagerPublicationRuntime>;

export type SocialManagerCapabilityHostDependencies = Readonly<{
  drafts: SocialManagerDraftStore;
  now: () => string;
  resolveAnalyticsBindingAsync: (
    caller: SocialManagerCaller,
    destination: SocialManagerDestination,
  ) => Promise<SocialManagerAnalyticsBinding | undefined>;
  resolveBindingAsync: (
    caller: SocialManagerCaller,
    destination: SocialManagerDestination,
  ) => Promise<SocialManagerPublicationBinding | undefined>;
  resolveMediaAsync: (
    caller: SocialManagerCaller,
    mediaIds: readonly string[],
  ) => Promise<readonly SocialMediaRef[]>;
  /*** Required for account analytics; without it account selections are not found. */
  resolveAccountAnalyticsBindingAsync?: (
    caller: SocialManagerCaller,
    selection: Pick<SocialManagerDestination, 'connectionId' | 'targetId'>,
  ) => Promise<SocialManagerAnalyticsBinding | undefined>;
}>;

/***
 * Bind capability and content preparation to immutable drafts, and analytics to owned destinations.
 * Post analytics needs the publication runtime, whose receipts prove that a `contentId` was published.
 */
export function createSocialManagerCapabilityOperations(
  input: SocialManagerCapabilityHostDependencies,
  callerOf: (request: Parameters<ApiHandler>[0]) => SocialManagerCaller | undefined,
  publications?: PublicationRuntime,
): Readonly<Record<string, SocialManagerCapabilityOperation>> {
  return {
    'projects.social.capabilities.read': operation('read', 'GET', (request) =>
      readCapabilityAsync(input, callerOf(request), request.query),
    ),
    'projects.social.content.validate': operation('create', 'POST', (request) =>
      validateContentAsync(input, callerOf(request), request.body),
    ),
    'projects.social.preview.prepare': operation('create', 'POST', (request) =>
      preparePreviewAsync(input, callerOf(request), request.body),
    ),
    'projects.social.analytics.capabilities': operation('read', 'GET', (request) =>
      readAnalyticsCapabilitiesAsync(input, publications, callerOf(request), request.query),
    ),
    'projects.social.analytics.retrieve': operation('create', 'POST', (request) =>
      retrieveAnalyticsAsync(input, publications, callerOf(request), request.body),
    ),
  };
}

/*** Resolve current provider capability for the selected immutable destination. */
async function readCapabilityAsync(
  input: SocialManagerCapabilityHostDependencies,
  caller: SocialManagerCaller | undefined,
  value: unknown,
) {
  const provider = await resolveProviderCapabilityAsync(input, caller, value);
  return provider.ok ? { body: provider.capability } : provider.failure;
}

/*** Validate exact draft content against the current provider capability and immutable media references. */
async function validateContentAsync(
  input: SocialManagerCapabilityHostDependencies,
  caller: SocialManagerCaller | undefined,
  value: unknown,
) {
  const content = await resolveContentAsync(input, caller, value);
  if (!content.ok) return content.failure;
  const { capability, resolved, media } = content;
  return { body: validateDestination(capability, resolved.destination, media) };
}

/*** Prepare a redaction-safe exact preview after validating the current destination and immutable media. */
async function preparePreviewAsync(
  input: SocialManagerCapabilityHostDependencies,
  caller: SocialManagerCaller | undefined,
  value: unknown,
) {
  const content = await resolveContentAsync(input, caller, value);
  if (!content.ok) return content.failure;
  const { selection, resolved, binding, capability, media } = content;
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

/*** Resolve the selected destination together with its current provider binding and capability. */
async function resolveProviderCapabilityAsync(
  input: SocialManagerCapabilityHostDependencies,
  caller: SocialManagerCaller | undefined,
  value: unknown,
) {
  const selection = readSocialManagerDraftSelection(value);
  if (!caller || !selection) return { ok: false, failure: response('invalid') } as const;
  const resolved = await resolveSocialManagerDraftDestinationAsync(input.drafts, caller, selection);
  if (!resolved) return { ok: false, failure: response('missing') } as const;
  const binding = await input.resolveBindingAsync(caller, resolved.destination);
  if (!binding) return { ok: false, failure: response('missing') } as const;
  const capability = await binding.provider.getCapabilityAsync(binding.target);
  if (!capability) return { ok: false, failure: response('missing') } as const;
  return { ok: true, caller, selection, resolved, binding, capability } as const;
}

/*** Extend the provider resolution with every immutable media reference of the destination. */
async function resolveContentAsync(
  input: SocialManagerCapabilityHostDependencies,
  caller: SocialManagerCaller | undefined,
  value: unknown,
) {
  const provider = await resolveProviderCapabilityAsync(input, caller, value);
  if (!provider.ok) return provider;
  const { mediaIds } = provider.resolved.destination;
  const media = await input.resolveMediaAsync(provider.caller, mediaIds);
  if (media.length !== mediaIds.length) return { ok: false, failure: response('missing') } as const;
  return { ...provider, media };
}

/*** Read provider-native metric availability for one authorized analytics selection. */
async function readAnalyticsCapabilitiesAsync(
  input: SocialManagerCapabilityHostDependencies,
  publications: PublicationRuntime | undefined,
  caller: SocialManagerCaller | undefined,
  value: unknown,
) {
  const analytics = await resolveAnalyticsAsync(input, publications, caller, value, undefined);
  if (!analytics.ok) return analytics.failure;
  return respondWithAnalyticsAsync(() =>
    getSocialAnalyticsCapabilitiesAsync({
      adapter: analytics.binding.analytics,
      query: analytics.query,
    }),
  );
}

/*** Retrieve provider-native observations without converting metrics, units, provenance, or windows. */
async function retrieveAnalyticsAsync(
  input: SocialManagerCapabilityHostDependencies,
  publications: PublicationRuntime | undefined,
  caller: SocialManagerCaller | undefined,
  value: unknown,
) {
  const maximumAgeMs = isRecord(value) ? value.maximumAgeMs : undefined;
  if (typeof maximumAgeMs !== 'number' || !Number.isFinite(maximumAgeMs) || maximumAgeMs < 0)
    return response('invalid');
  const reporting = readSocialManagerAnalyticsWindow(value);
  if (!reporting) return response('invalid');
  const analytics = await resolveAnalyticsAsync(
    input,
    publications,
    caller,
    value,
    reporting.window,
  );
  if (!analytics.ok) return analytics.failure;
  return respondWithAnalyticsAsync(() =>
    retrieveSocialAnalyticsAsync({
      adapter: analytics.binding.analytics,
      query: analytics.query,
      observedAt: input.now(),
      maximumAgeMs,
    }),
  );
}

/*** Report a provider or canonical Social rejection as unavailable instead of repairing its data. */
async function respondWithAnalyticsAsync(readAsync: () => Promise<unknown>) {
  try {
    return { body: await readAsync() };
  } catch {
    return { status: 502, body: { error: { code: 'social_analytics_unavailable' } } };
  }
}

/*** Resolve analytics provenance from the trusted caller and an owned, discovered destination. */
async function resolveAnalyticsAsync(
  input: SocialManagerCapabilityHostDependencies,
  publications: PublicationRuntime | undefined,
  caller: SocialManagerCaller | undefined,
  value: unknown,
  window: SocialAnalyticsQuery['window'],
) {
  const selection = readSocialManagerAnalyticsSelection(value);
  const metricIds = readMetricIds(value);
  if (!caller || !selection || !metricIds)
    return { ok: false, failure: response('invalid') } as const;
  const binding = await resolveSocialManagerAnalyticsSelectionAsync(
    input,
    publications,
    caller,
    selection,
  );
  if (!binding) return { ok: false, failure: response('missing') } as const;
  return {
    ok: true,
    binding,
    query: createAnalyticsQuery(
      caller,
      { authorizationRef: binding.connection.authorizationRef, target: binding.target },
      metricIds,
      selection.contentId,
      window,
    ),
  } as const;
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
    ...(destination.text.trim() && media.length === 0 ? ['text'] : []),
    ...(destination.link === undefined ? [] : ['link']),
    ...media.map((item) => item.kind),
  ];
  return required
    .filter(
      (kind) => !capability.contentTypes.includes(kind as 'image' | 'link' | 'text' | 'video'),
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

/*** Declare one canonical capability operation. */
function operation(
  intent: SocialManagerCapabilityOperation['intent'],
  method: SocialManagerCapabilityOperation['method'],
  handler: ApiHandler,
): SocialManagerCapabilityOperation {
  return { intent, method, handler };
}

/*** Return one redacted invalid or absent Social Manager capability response. */
function response(kind: 'invalid' | 'missing') {
  const code =
    kind === 'invalid' ? 'invalid_social_capability_request' : 'social_destination_not_found';
  return { status: kind === 'invalid' ? 400 : 404, body: { error: { code } } };
}
