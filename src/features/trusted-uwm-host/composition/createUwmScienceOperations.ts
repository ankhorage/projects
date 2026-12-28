import {
  calculateUwmPollutantLoadScenario,
  compareBgiBioassayMeasurements,
  compareBioassayEffectEstimates,
  compareUwmPollutantLoadScenarios,
  predictCalibratedEffect,
} from '@ankhorage/templates';
import type {
  UwmBgiBioassayMeasurement,
  UwmBioassayMeasurement,
  UwmEffectModelEstimate,
  UwmPollutantLoadScenarioInput,
} from '@ankhorage/templates';
import { isRecord } from '@ankhorage/utility/object';

import type { UwmHostContext, UwmHostHandlers } from '../../../types/uwmHost.js';
import { UWM_HOST_OPERATIONS } from '../constants/uwmOperations.js';
import { uwmResponse } from '../utils/uwmResponse.js';

/*** Bind published UWM scientific rules without reproducing their scientific policy in Projects. */
export function createUwmScienceOperations(context: UwmHostContext): UwmHostHandlers {
  return {
    [UWM_HOST_OPERATIONS.scenarioCalculate.id]: calculateScenario(context),
    [UWM_HOST_OPERATIONS.scenarioCompare.id]: compareScenarios(),
    [UWM_HOST_OPERATIONS.effectPredict.id]: predictEffect(),
    [UWM_HOST_OPERATIONS.effectCompare.id]: compareEffects(),
    [UWM_HOST_OPERATIONS.effectBgiCompare.id]: compareBgiEffects(),
  };
}

/*** Calculate one published scenario and optionally append its model candidate through the declared record operation. */
function calculateScenario(context: UwmHostContext): UwmHostHandlers[string] {
  return async (request, caller) => {
    const body = readObject(request.body);
    const input = body?.input;
    if (!isRecord(input)) return uwmResponse(400, 'invalid_scenario_request');
    const result = calculateUwmPollutantLoadScenario(
      input as unknown as UwmPollutantLoadScenarioInput,
    );
    if (body?.persist !== true || result.status !== 'complete') return { body: { data: result } };
    const persisted = await context.invokeAsync(caller, {
      operationId: 'model_estimate.create',
      body: result.candidate,
    });
    return persisted.status === 201
      ? { body: { data: { result, persisted: persisted.body } } }
      : persisted;
  };
}

/*** Compare two caller-supplied, explicitly documented scenarios with the published rule. */
function compareScenarios(): UwmHostHandlers[string] {
  return (request) => {
    const body = readObject(request.body);
    if (!isRecord(body?.baseline) || !isRecord(body.changed)) {
      return uwmResponse(400, 'invalid_scenario_comparison_request');
    }
    return {
      body: {
        data: calculateScenarioComparison(
          body.baseline as unknown as UwmPollutantLoadScenarioInput,
          body.changed as unknown as UwmPollutantLoadScenarioInput,
        ),
      },
    };
  };
}

/*** Evaluate only the supplied versioned calibration and sample context. */
function predictEffect(): UwmHostHandlers[string] {
  return (request) => {
    const body = readObject(request.body);
    if (!body) return uwmResponse(400, 'invalid_effect_prediction_request');
    return { body: { data: predictCalibratedEffect(body) } };
  };
}

/*** Compare a measured bioassay with supplied modelled estimates without recasting either as the other. */
function compareEffects(): UwmHostHandlers[string] {
  return (request) => {
    const body = readObject(request.body);
    if (!isRecord(body?.measurement) || !Array.isArray(body.estimates)) {
      return uwmResponse(400, 'invalid_effect_comparison_request');
    }
    return {
      body: {
        data: compareBioassayEffectEstimates(
          body.measurement as unknown as UwmBioassayMeasurement,
          body.estimates as UwmEffectModelEstimate[],
        ),
      },
    };
  };
}

/*** Compare BGI bioassays only when both documented pairing inputs are present. */
function compareBgiEffects(): UwmHostHandlers[string] {
  return (request) => {
    const body = readObject(request.body);
    if (!isRecord(body?.influent) || !isRecord(body.effluent)) {
      return uwmResponse(400, 'invalid_bgi_effect_comparison_request');
    }
    return {
      body: {
        data: compareBgiBioassayMeasurements(
          body.influent as unknown as UwmBgiBioassayMeasurement,
          body.effluent as unknown as UwmBgiBioassayMeasurement,
        ),
      },
    };
  };
}

/*** Invoke the published comparison export through its named public API. */
function calculateScenarioComparison(
  baseline: UwmPollutantLoadScenarioInput,
  changed: UwmPollutantLoadScenarioInput,
) {
  return calculateUwmPollutantLoadScenarioComparison(baseline, changed);
}

/*** Keep the published default export behind one local, typed invocation boundary. */
function calculateUwmPollutantLoadScenarioComparison(
  baseline: UwmPollutantLoadScenarioInput,
  changed: UwmPollutantLoadScenarioInput,
) {
  return compareUwmPollutantLoadScenarios(baseline, changed);
}

/*** Reject non-object transport bodies before handing them to a scientific rule. */
function readObject(value: unknown): Record<string, unknown> | undefined {
  return isRecord(value) ? value : undefined;
}
