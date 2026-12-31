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
    if (!sample.ok) return uwmResponse(404, 'scientific_record_not_found');
    const result = predictCalibratedEffect({
      model,
      sample: sample.data,
      input_value: inputValue,
      input_unit: inputUnit,
    });
    if (body.persist !== true || result.status !== 'evaluable') return { body: { data: result } };
    const persisted = await context.invokeAsync(caller, {
      operationId: 'model_estimate.create',
      body: createPersistedEffectEstimate(result.estimate, model, new Date().toISOString()),
    });
    return persisted.status === 201
      ? { body: { data: { result, persisted: persisted.body } } }
      : {
          body: { data: { result, persistence: persistenceFailure(persisted) } },
          status: persisted.status,
        };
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
              estimates.flatMap(({ data }) => (data === undefined ? [] : [data])),
            ),
          },
        }
      : uwmResponse(404, 'scientific_record_not_found');
  };
}

/*** Store a predicted effect in canonical estimate fields with its exact scientific provenance. */
function createPersistedEffectEstimate(
  estimate: UwmEffectModelEstimate,
  model: NonNullable<ReturnType<typeof readUwmScienceInput.calibration>>,
  computedAt: string,
): UwmRecord {
  return {
    model_name: estimate.model.id,
    model_version: estimate.model.version,
    parameter: estimate.model.effect_endpoint,
    value: estimate.value,
    unit: estimate.model.output_unit,
    computed_at: computedAt,
    interval_start: estimate.sample.interval_start,
    interval_end: estimate.sample.interval_end,
    ...(estimate.uncertainty === undefined ? {} : { uncertainty: estimate.uncertainty }),
    ...(estimate.uncertainty_basis === undefined
      ? {}
      : { uncertainty_basis: estimate.uncertainty_basis }),
    provenance: {
      kind: 'calibrated_effect_prediction',
      sample_id: estimate.sample.id,
      assay_name: estimate.model.assay_name,
      method: estimate.model.method,
      calibration_provenance: estimate.model.calibration_provenance,
      input_name: estimate.input_name,
      input_value: estimate.input_value,
      input_unit: estimate.input_unit,
      input_range: model.input_range,
      calibration: model.calibration,
    },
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
  if (!result.ok) return { ok: false as const };
  const record = result.data;
  const provenance = isRecord(record.provenance) ? record.provenance : undefined;
  const sampleId = readUwmScienceInput.text(provenance?.sample_id);
  const estimate = readEffectEstimate(record);
  if (provenance?.kind !== 'calibrated_effect_prediction' || !sampleId || !estimate) {
    return { ok: true as const, data: undefined };
  }
  const sample = await readEffectSampleAsync(context, caller, sampleId);
  if (!sample.ok) return { ok: false as const };
  if (
    record.interval_start !== sample.data.interval_start ||
    record.interval_end !== sample.data.interval_end
  ) {
    return { ok: true as const, data: undefined };
  }
  return {
    ok: true as const,
    data: { ...estimate, sample: sample.data },
  };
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
/*** Decode only the scientific fields actually preserved by a canonical estimate row. */
function readEffectEstimate(value: UwmRecord): Omit<UwmEffectModelEstimate, 'sample'> | undefined {
  const provenance = isRecord(value.provenance) ? value.provenance : {};
  const id = readUwmScienceInput.text(value.model_name);
  const version = readUwmScienceInput.text(value.model_version);
  const effectEndpoint = readUwmScienceInput.text(value.parameter);
  const outputUnit = readUwmScienceInput.text(value.unit);
  const assayName = readUwmScienceInput.text(provenance.assay_name);
  const method = readUwmScienceInput.text(provenance.method);
  const calibrationProvenance = readUwmScienceInput.text(provenance.calibration_provenance);
  const inputName = readUwmScienceInput.text(provenance.input_name);
  const inputUnit = readUwmScienceInput.text(provenance.input_unit);
  const inputValue = provenance.input_value;
  const resultValue = value.value;
  const uncertainty = value.uncertainty;
  const uncertaintyBasis = value.uncertainty_basis;
  const parsedUncertaintyBasis = readUwmScienceInput.text(uncertaintyBasis);
  if (
    !id ||
    !version ||
    !effectEndpoint ||
    !outputUnit ||
    !assayName ||
    !method ||
    !calibrationProvenance ||
    !inputName ||
    !inputUnit ||
    typeof inputValue !== 'number' ||
    !Number.isFinite(inputValue) ||
    typeof resultValue !== 'number' ||
    !Number.isFinite(resultValue) ||
    (uncertainty !== undefined &&
      (typeof uncertainty !== 'number' || !Number.isFinite(uncertainty))) ||
    (uncertaintyBasis !== undefined && parsedUncertaintyBasis === undefined)
  ) {
    return undefined;
  }
  return {
    model: {
      id,
      version,
      assay_name: assayName,
      effect_endpoint: effectEndpoint,
      method,
      output_unit: outputUnit,
      calibration_provenance: calibrationProvenance,
    },
    input_name: inputName,
    input_value: inputValue,
    input_unit: inputUnit,
    value: resultValue,
    ...(uncertainty === undefined ? {} : { uncertainty }),
    ...(parsedUncertaintyBasis === undefined ? {} : { uncertainty_basis: parsedUncertaintyBasis }),
  };
}
