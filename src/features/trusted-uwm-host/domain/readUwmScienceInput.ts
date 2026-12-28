import type {
  UwmBgiBioassayMeasurement,
  UwmCalibratedEffectModel,
  UwmPollutantLoadScenarioInput,
  UwmScenarioRange,
} from '@ankhorage/templates';
import { isRecord } from '@ankhorage/utility/object';

/*** Decode complete scientific transport values without coercion or inferred defaults. */
export const readUwmScienceInput = {
  calibration: (value: unknown): undefined | UwmCalibratedEffectModel =>
    isModel(value) ? value : undefined,
  object: (value: unknown): Record<string, unknown> | undefined =>
    isRecord(value) ? value : undefined,
  pairing: (value: unknown): undefined | UwmBgiBioassayMeasurement['pairing'] =>
    isPairing(value) ? value : undefined,
  scenario: (value: unknown): undefined | UwmPollutantLoadScenarioInput =>
    isScenario(value) ? value : undefined,
  text: (value: unknown): string | undefined => (isText(value) ? value : undefined),
  textArray: (value: unknown): readonly string[] | undefined =>
    Array.isArray(value) && value.every(isText) ? value : undefined,
};

function isScenario(value: unknown): value is UwmPollutantLoadScenarioInput {
  return (
    isRecord(value) &&
    isScenarioDescription(value) &&
    isScenarioProvenance(value.provenance) &&
    isRunoff(value.runoff) &&
    isOptionalText(value.locationId) &&
    isOptionalText(value.eventId) &&
    isBgiTreatment(value.bgiTreatment)
  );
}

/*** Validate the scalar scientific inputs required to identify one scenario. */
function isScenarioDescription(value: Record<string, unknown>): boolean {
  const { concentration, concentrationUnit, intervalEnd, intervalStart, pollutant, scenarioId } =
    value;
  return (
    isText(scenarioId) &&
    isText(pollutant) &&
    isText(intervalStart) &&
    isText(intervalEnd) &&
    concentrationUnit === 'mg/L' &&
    isRange(concentration)
  );
}

/*** Validate the declared provenance without accepting inferred source evidence. */
function isScenarioProvenance(value: unknown): boolean {
  if (!isRecord(value) || !Array.isArray(value.sources)) return false;
  const { inputBasis, modelName, modelVersion, sources } = value;
  return (
    isText(modelName) &&
    isText(modelVersion) &&
    isText(inputBasis) &&
    sources.every(isScenarioSource)
  );
}

/*** Validate one explicitly declared source reference and its stated basis. */
function isScenarioSource(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const { basis, reference } = value;
  return isText(reference) && isText(basis);
}

/*** Keep optional record references absent or textually valid. */
function isOptionalText(value: unknown): boolean {
  return value === undefined || isText(value);
}

/*** Validate the optional BGI treatment assumptions when a scenario declares them. */
function isBgiTreatment(value: unknown): boolean {
  if (value === undefined) return true;
  if (!isRecord(value)) return false;
  const { basis, retainedPollutantFraction, treatedRunoffFraction } = value;
  return isRange(treatedRunoffFraction) && isRange(retainedPollutantFraction) && isText(basis);
}
function isRange(value: unknown): value is UwmScenarioRange {
  return isRecord(value) && isNumber(value.lower) && isNumber(value.point) && isNumber(value.upper);
}
function isRunoff(value: unknown): boolean {
  return (
    isRecord(value) &&
    ((value.kind === 'measured_runoff_volume' && value.unit === 'm3' && isRange(value.volume)) ||
      (value.kind === 'catchment_runoff' &&
        value.areaUnit === 'm2' &&
        value.precipitationUnit === 'mm' &&
        value.coefficientUnit === '1' &&
        isRange(value.catchmentArea) &&
        isRange(value.precipitationDepth) &&
        isRange(value.runoffCoefficient)))
  );
}
function isModel(value: unknown): value is UwmCalibratedEffectModel {
  if (!isRecord(value)) return false;
  const {
    assay_name,
    calibration,
    effect_endpoint,
    id,
    input_name,
    input_range,
    input_unit,
    method,
    output_unit,
    version,
  } = value;
  return (
    [id, version, assay_name, effect_endpoint, method, input_name, input_unit, output_unit].every(
      isText,
    ) &&
    isRecord(input_range) &&
    isNumber(input_range.minimum) &&
    isNumber(input_range.maximum) &&
    (calibration === undefined || (isRecord(calibration) && isText(calibration.provenance)))
  );
}
function isPairing(value: unknown): value is UwmBgiBioassayMeasurement['pairing'] {
  return (
    isRecord(value) &&
    isText(value.pair_id) &&
    (value.role === 'influent' || value.role === 'effluent') &&
    isRecord(value.sample) &&
    isText(value.sample.id) &&
    isText(value.sample.interval_start) &&
    isText(value.sample.interval_end) &&
    isText(value.coverage_basis) &&
    isText(value.flow_basis)
  );
}
function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}
function isNumber(value: unknown): value is number {
  return typeof value === 'number';
}
