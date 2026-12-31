import type { UwmEffectModelEstimate } from '@ankhorage/templates';
import { isRecord } from '@ankhorage/utility/object';

import type { UwmRecord } from '../../../types/uwm.js';

import { readUwmScienceInput } from './readUwmScienceInput.js';

/*** Decode only preserved canonical scientific fields without supplying missing evidence. */
export function readUwmEffectEstimate(
  value: UwmRecord,
): undefined | { estimate: Omit<UwmEffectModelEstimate, 'sample'>; sampleId: string } {
  const provenance = isRecord(value.provenance) ? value.provenance : {};
  if (provenance.kind !== 'calibrated_effect_prediction') return undefined;
  const identity = readIdentity(value, provenance);
  const inputValue = typeof provenance.input_value === 'number' ? provenance.input_value : NaN;
  const resultValue = typeof value.value === 'number' ? value.value : NaN;
  const { uncertainty } = value;
  const parsedUncertainty = typeof uncertainty === 'number' ? uncertainty : undefined;
  const uncertaintyBasis = value.uncertainty_basis;
  const parsedUncertaintyBasis = readUwmScienceInput.text(uncertaintyBasis);
  if (
    identity === undefined ||
    ![inputValue, resultValue, ...(uncertainty === undefined ? [] : [uncertainty])].every(
      (number) => typeof number === 'number' && Number.isFinite(number),
    ) ||
    (uncertaintyBasis !== undefined && parsedUncertaintyBasis === undefined)
  )
    return undefined;
  return {
    sampleId: identity.sampleId,
    estimate: {
      model: identity.model,
      input_name: identity.inputName,
      input_unit: identity.inputUnit,
      input_value: inputValue,
      value: resultValue,
      ...(parsedUncertainty === undefined ? {} : { uncertainty: parsedUncertainty }),
      ...(parsedUncertaintyBasis === undefined
        ? {}
        : { uncertainty_basis: parsedUncertaintyBasis }),
    },
  };
}

/*** Read the model and sample identity preserved across canonical fields and provenance. */
function readIdentity(value: UwmRecord, provenance: Record<string, unknown>) {
  const text = (input: unknown) => readUwmScienceInput.text(input) ?? '';
  const fields = {
    id: text(value.model_name),
    version: text(value.model_version),
    effectEndpoint: text(value.parameter),
    outputUnit: text(value.unit),
    assayName: text(provenance.assay_name),
    method: text(provenance.method),
    calibrationProvenance: text(provenance.calibration_provenance),
    inputName: text(provenance.input_name),
    inputUnit: text(provenance.input_unit),
    sampleId: text(provenance.sample_id),
  };
  if (Object.values(fields).some((field) => field.length === 0)) return undefined;
  const {
    id,
    version,
    effectEndpoint,
    outputUnit,
    assayName,
    method,
    calibrationProvenance,
    inputName,
    inputUnit,
    sampleId,
  } = fields;
  return {
    sampleId,
    inputName,
    inputUnit,
    model: {
      id,
      version,
      assay_name: assayName,
      effect_endpoint: effectEndpoint,
      method,
      output_unit: outputUnit,
      calibration_provenance: calibrationProvenance,
    },
  };
}
