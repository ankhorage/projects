import type { ApiResponse } from '@ankhorage/api';
import {
  calculateUwmPollutantLoadScenario,
  compareBgiBioassayMeasurements,
  compareBioassayEffectEstimates,
  compareUwmPollutantLoadScenarios,
  predictCalibratedEffect,
} from '@ankhorage/templates';
import type {
  UwmBioassayMeasurement,
  UwmEffectModelEstimate,
  UwmEffectSample,
} from '@ankhorage/templates';
import { isRecord } from '@ankhorage/utility/object';

import type { UwmCaller, UwmRecord } from '../../../types/uwm.js';
import type { UwmHostContext, UwmHostHandlers } from '../../../types/uwmHost.js';
import { UWM_HOST_OPERATIONS } from '../constants/uwmOperations.js';
import { readUwmScienceInput } from '../domain/readUwmScienceInput.js';
import { readUwmRows } from '../utils/readUwmRows.js';
import { uwmResponse } from '../utils/uwmResponse.js';

/*** Bind published scientific rules to visible evidence and explicit researcher assumptions. */
export function createUwmScienceOperations(context: UwmHostContext): UwmHostHandlers {
  return {
    [UWM_HOST_OPERATIONS.scenarioCalculate.id]: calculateScenario(context),
    [UWM_HOST_OPERATIONS.scenarioCompare.id]: compareScenarios(),
    [UWM_HOST_OPERATIONS.effectPredict.id]: predictEffect(context),
    [UWM_HOST_OPERATIONS.effectCompare.id]: compareEffects(context),
    [UWM_HOST_OPERATIONS.effectBgiCompare.id]: compareBgiEffects(context),
  };
}

/*** Calculate explicit researcher assumptions after verifying referenced records are visible. */
function calculateScenario(context: UwmHostContext): UwmHostHandlers[string] {
  return async (request, caller) => {
    const body = readUwmScienceInput.object(request.body);
    const input = readUwmScienceInput.scenario(body?.input);
    if (!body || !input) return uwmResponse(400, 'invalid_scenario_request');
    const references = await Promise.all([
      ...(input.locationId === undefined
        ? []
        : [readVisibleAsync(context, caller, 'location', input.locationId)]),
      ...(input.eventId === undefined
        ? []
        : [readVisibleAsync(context, caller, 'event', input.eventId)]),
    ]);
    if (references.some((reference) => !reference.ok)) {
      return uwmResponse(404, 'scientific_record_not_found');
    }
    const result = calculateUwmPollutantLoadScenario(input);
    if (body.persist !== true || result.status !== 'complete') return { body: { data: result } };
    const persisted = await context.invokeAsync(caller, {
      operationId: 'model_estimate.create',
      body: createPersistedCandidate(result, new Date().toISOString()),
    });
    return persisted.status === 201
      ? { body: { data: { result, persisted: persisted.body } } }
      : {
          body: { data: { result, persistence: persistenceFailure(persisted) } },
          status: persisted.status,
        };
  };
}

/*** Compare two explicit researcher scenario assumptions through the published rule. */
function compareScenarios(): UwmHostHandlers[string] {
  return (request) => {
    const body = readUwmScienceInput.object(request.body);
    const baseline = readUwmScienceInput.scenario(body?.baseline);
    const changed = readUwmScienceInput.scenario(body?.changed);
    return baseline && changed
      ? { body: { data: compareUwmPollutantLoadScenarios(baseline, changed) } }
      : uwmResponse(400, 'invalid_scenario_comparison_request');
  };
}

/*** Evaluate an explicit calibration against one visible sample rather than caller-supplied evidence. */
function predictEffect(context: UwmHostContext): UwmHostHandlers[string] {
  return async (request, caller) => {
    const body = readUwmScienceInput.object(request.body);
    const model = readUwmScienceInput.calibration(body?.assumptions);
    const sampleId = readUwmScienceInput.text(body?.sampleId);
    const inputValue = body?.inputValue;
    const inputUnit = readUwmScienceInput.text(body?.inputUnit);
    if (!body || !model || !sampleId || typeof inputValue !== 'number' || !inputUnit) {
      return uwmResponse(400, 'invalid_effect_prediction_request');
    }
    const sample = await readEffectSampleAsync(context, caller, sampleId);
    return sample.ok
      ? {
          body: {
            data: predictCalibratedEffect({
              model,
              sample: sample.data,
              input_value: inputValue,
              input_unit: inputUnit,
            }),
          },
        }
      : uwmResponse(404, 'scientific_record_not_found');
  };
}

/*** Compare one visible bioassay and sample against visible persisted model estimates. */
function compareEffects(context: UwmHostContext): UwmHostHandlers[string] {
  return async (request, caller) => {
    const body = readUwmScienceInput.object(request.body);
    const bioassayId = readUwmScienceInput.text(body?.bioassayId);
    const sampleId = readUwmScienceInput.text(body?.sampleId);
    const estimateIds = readUwmScienceInput.textArray(body?.estimateIds);
    if (!body || !bioassayId || !sampleId || !estimateIds)
      return uwmResponse(400, 'invalid_effect_comparison_request');
    const measurement = await readMeasurementAsync(context, caller, bioassayId, sampleId);
    const estimates = await Promise.all(
      estimateIds.map((id) => readEstimateAsync(context, caller, id)),
    );
    return measurement.ok && estimates.every((estimate) => estimate.ok)
      ? {
          body: {
            data: compareBioassayEffectEstimates(
              measurement.data,
              estimates.map(({ data }) => data),
            ),
          },
        }
      : uwmResponse(404, 'scientific_record_not_found');
  };
}

/*** Compare visible bioassays using explicitly documented pairing assumptions. */
function compareBgiEffects(context: UwmHostContext): UwmHostHandlers[string] {
  return async (request, caller) => {
    const body = readUwmScienceInput.object(request.body);
    const influent = await readBgiMeasurementAsync(context, caller, body?.influent);
    const effluent = await readBgiMeasurementAsync(context, caller, body?.effluent);
    return influent.ok && effluent.ok
      ? { body: { data: compareBgiBioassayMeasurements(influent.data, effluent.data) } }
      : uwmResponse(404, 'scientific_record_not_found');
  };
}

/*** Preserve complete rule input, researcher assumptions and bounds in a persisted estimate. */
function createPersistedCandidate(
  result: Extract<ReturnType<typeof calculateUwmPollutantLoadScenario>, { status: 'complete' }>,
  computedAt: string,
): UwmRecord {
  return {
    ...result.candidate,
    computed_at: computedAt,
    uncertainty: result.downstreamLoad.upper - result.downstreamLoad.lower,
    provenance: {
      kind: 'researcher_assumptions',
      scenario: result.input,
      bounds: {
        incoming_load: result.incomingLoad,
        downstream_load: result.downstreamLoad,
        bgi_retained_load: result.bgiRetainedLoad,
      },
      conversion: result.conversion,
      unresolved_mass_pathways: result.unresolvedMassPathways,
    },
  };
}

/*** Return the actual failed write status without representing it as persisted evidence. */
function persistenceFailure(response: ApiResponse): UwmRecord {
  return { status: 'failed', status_code: response.status, response: response.body };
}

/*** Resolve one declared record only through the caller-scoped host operation. */
async function readVisibleAsync(
  context: UwmHostContext,
  caller: UwmCaller,
  resource: string,
  id: string,
): Promise<{ readonly data: UwmRecord; readonly ok: true } | { readonly ok: false }> {
  const response = await context.invokeAsync(caller, {
    operationId: `${resource}.get`,
    params: { id },
  });
  const [record] = response.status === 200 ? readUwmRows(response) : [];
  return record === undefined ? { ok: false } : { ok: true, data: record };
}

/*** Decode the stored sample fields required by the Templates effect-rule contract. */
async function readEffectSampleAsync(context: UwmHostContext, caller: UwmCaller, id: string) {
  const result = await readVisibleAsync(context, caller, 'sample', id);
  return result.ok && isEffectSample(result.data)
    ? { ok: true as const, data: result.data }
    : { ok: false as const };
}

/*** Join a visible stored bioassay to its visible stored source sample. */
async function readMeasurementAsync(
  context: UwmHostContext,
  caller: UwmCaller,
  bioassayId: string,
  sampleId: string,
) {
  const [bioassay, sample] = await Promise.all([
    readVisibleAsync(context, caller, 'bioassay_result', bioassayId),
    readEffectSampleAsync(context, caller, sampleId),
  ]);
  return bioassay.ok &&
    sample.ok &&
    isBioassay(bioassay.data) &&
    bioassay.data.sample_id === sample.data.id
    ? { ok: true as const, data: { bioassay: bioassay.data, sample: sample.data } }
    : { ok: false as const };
}

/*** Decode one visible persisted model estimate into the published comparison shape. */
async function readEstimateAsync(context: UwmHostContext, caller: UwmCaller, id: string) {
  const result = await readVisibleAsync(context, caller, 'model_estimate', id);
  return result.ok && isEffectEstimate(result.data)
    ? { ok: true as const, data: result.data }
    : { ok: false as const };
}

/*** Join stored evidence to the caller-declared non-evidence BGI pairing basis. */
async function readBgiMeasurementAsync(context: UwmHostContext, caller: UwmCaller, value: unknown) {
  const input = readUwmScienceInput.object(value);
  const bioassayId = readUwmScienceInput.text(input?.bioassayId);
  const sampleId = readUwmScienceInput.text(input?.sampleId);
  const pairing = readUwmScienceInput.pairing(input?.pairing);
  if (!bioassayId || !sampleId || !pairing) return { ok: false as const };
  const measurement = await readMeasurementAsync(context, caller, bioassayId, sampleId);
  return measurement.ok && pairing.sample.id === measurement.data.sample.id
    ? { ok: true as const, data: { bioassay: measurement.data.bioassay, pairing } }
    : { ok: false as const };
}

function isEffectSample(value: UwmRecord): value is UwmRecord & UwmEffectSample {
  return (
    readUwmScienceInput.text(value.id) !== undefined &&
    readUwmScienceInput.text(value.interval_start) !== undefined &&
    readUwmScienceInput.text(value.interval_end) !== undefined
  );
}
function isBioassay(value: UwmRecord): value is UwmRecord & UwmBioassayMeasurement['bioassay'] {
  const {
    assay_name,
    effect_endpoint,
    id,
    method,
    quality_status,
    sample_id,
    unit,
    value: resultValue,
    value_state,
  } = value;
  return (
    [id, sample_id, assay_name, effect_endpoint, method, value_state, quality_status].every(
      (item) => readUwmScienceInput.text(item) !== undefined,
    ) &&
    (resultValue === undefined || typeof resultValue === 'number') &&
    (unit === undefined || readUwmScienceInput.text(unit) !== undefined)
  );
}
function isEffectEstimate(value: UwmRecord): value is UwmRecord & UwmEffectModelEstimate {
  const { model } = value;
  const { assay_name, calibration_provenance, effect_endpoint, id, method, output_unit, version } =
    isRecord(model) ? model : {};
  return (
    isRecord(value.sample) &&
    isEffectSample(value.sample) &&
    isRecord(model) &&
    [id, version, assay_name, effect_endpoint, method, output_unit, calibration_provenance].every(
      (item) => readUwmScienceInput.text(item) !== undefined,
    ) &&
    readUwmScienceInput.text(value.input_name) !== undefined &&
    typeof value.input_value === 'number' &&
    readUwmScienceInput.text(value.input_unit) !== undefined &&
    typeof value.value === 'number' &&
    (value.uncertainty === undefined || typeof value.uncertainty === 'number') &&
    (value.uncertainty_basis === undefined ||
      readUwmScienceInput.text(value.uncertainty_basis) !== undefined)
  );
}
