import type { ApiResponse } from '@ankhorage/api';
import { isRecord } from '@ankhorage/utility/object';

import type { UwmCaller, UwmEventRules, UwmRecord } from '../../../types/uwm.js';
import type { UwmHostContext, UwmHostHandlers } from '../../../types/uwmHost.js';
import { UWM_HOST_OPERATIONS } from '../constants/uwmOperations.js';
import { readUwmEventRequest } from '../domain/readUwmEventRequest.js';
import { readUwmRows } from '../utils/readUwmRows.js';
import { uwmResponse } from '../utils/uwmResponse.js';

/*** Run the template-owned event rules over the records visible to the caller. */
export function createUwmEventOperations(
  context: UwmHostContext,
  rules: UwmEventRules,
): UwmHostHandlers {
  return {
    [UWM_HOST_OPERATIONS.eventCandidates.id]: deriveCandidates(context, rules),
    [UWM_HOST_OPERATIONS.eventEvidence.id]: assessEvidence(context, rules),
    [UWM_HOST_OPERATIONS.compare.id]: compareMeasurements(context, rules),
  };
}

/*** Derive unsaved candidates from the visible observations. */
function deriveCandidates(context: UwmHostContext, rules: UwmEventRules): UwmHostHandlers[string] {
  return async (request, caller) => {
    const candidateRules = readUwmEventRequest.candidateRules(request.body);
    if (!candidateRules) return uwmResponse(400, 'invalid_rules');
    const loaded = await loadAsync(context, caller, ['environmental_observation']);
    if ('response' in loaded) return loaded.response;
    const [observations = []] = loaded.records;
    return { body: { data: rules.createCandidates(observations, candidateRules) } };
  };
}

/*** Assess one visible event against the visible records around it. */
function assessEvidence(context: UwmHostContext, rules: UwmEventRules): UwmHostHandlers[string] {
  return async (request, caller) => {
    const window = readUwmEventRequest.contextWindow(
      isRecord(request.body) ? request.body.window : undefined,
    );
    const eventId = isRecord(request.body) ? request.body.eventId : undefined;
    if (!window || typeof eventId !== 'string' || !eventId) {
      return uwmResponse(400, 'invalid_evidence_request');
    }
    const found = await context.invokeAsync(caller, {
      operationId: 'event.get',
      params: { id: eventId },
    });
    const [event] = found.status === 200 ? readUwmRows(found) : [];
    if (!event) return found.status === 200 ? uwmResponse(404, 'event_not_found') : found;
    const loaded = await loadAsync(context, caller, [
      'event',
      'sample',
      'environmental_observation',
      'model_estimate',
      'location',
    ]);
    if ('response' in loaded) return loaded.response;
    const [events = [], samples = [], observations = [], estimates = [], locations = []] =
      loaded.records;
    return {
      body: {
        data: {
          assessment: rules.assessEvent({
            event,
            events,
            samples,
            observations,
            estimates,
            window,
          }),
          samplingPriorities: rules.rankSamplingLocations(event, locations, samples),
        },
      },
    };
  };
}

/*** Compare visible estimates with visible measurements. */
function compareMeasurements(
  context: UwmHostContext,
  rules: UwmEventRules,
): UwmHostHandlers[string] {
  return async (request, caller) => {
    const eventId = isRecord(request.body) ? request.body.eventId : undefined;
    if (eventId !== undefined && typeof eventId !== 'string') {
      return uwmResponse(400, 'invalid_comparison_request');
    }
    const loaded = await loadAsync(context, caller, [
      'model_estimate',
      'environmental_observation',
    ]);
    if ('response' in loaded) return loaded.response;
    const [estimates = [], observations = []] = loaded.records;
    const selected =
      eventId === undefined
        ? estimates
        : estimates.filter((estimate) => estimate.event_id === eventId);
    return { body: { data: rules.compareModelEstimates(selected, observations) } };
  };
}

/*** List several collections and stop at the first one the caller may not read. */
async function loadAsync(
  context: UwmHostContext,
  caller: UwmCaller,
  resources: readonly string[],
): Promise<
  Readonly<{ records: readonly (readonly UwmRecord[])[] }> | Readonly<{ response: ApiResponse }>
> {
  const responses = await Promise.all(
    resources.map((resource) => context.invokeAsync(caller, { operationId: `${resource}.list` })),
  );
  const failed = responses.find((response) => response.status !== 200);
  return failed ? { response: failed } : { records: responses.map(readUwmRows) };
}
