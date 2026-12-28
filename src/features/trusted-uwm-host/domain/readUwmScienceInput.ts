import type {
  UwmBgiBioassayMeasurement,
  UwmCalibratedEffectModel,
  UwmPollutantLoadScenarioInput,
  UwmScenarioRange,
} from '@ankhorage/templates';
import { isRecord } from '@ankhorage/utility/object';

/*** Decode complete scientific transport values without coercion or inferred defaults. */
export const readUwmScienceInput = {
  calibration: (value: unknown): UwmCalibratedEffectModel | undefined =>
    isModel(value) ? value : undefined,
  object: (value: unknown): Record<string, unknown> | undefined =>
    isRecord(value) ? value : undefined,
  pairing: (value: unknown): UwmBgiBioassayMeasurement['pairing'] | undefined =>
    isPairing(value) ? value : undefined,
  scenario: (value: unknown): UwmPollutantLoadScenarioInput | undefined =>
    isScenario(value) ? value : undefined,
  text: (value: unknown): string | undefined => (isText(value) ? value : undefined),
  textArray: (value: unknown): readonly string[] | undefined =>
    Array.isArray(value) && value.every(isText) ? value : undefined,
};

function isScenario(value: unknown): value is UwmPollutantLoadScenarioInput {
  return (
    isRecord(value) &&
    isText(value.scenarioId) &&
    isText(value.pollutant) &&
    isText(value.intervalStart) &&
    isText(value.intervalEnd) &&
    value.concentrationUnit === 'mg/L' &&
    isRange(value.concentration) &&
    isRecord(value.provenance) &&
    isText(value.provenance.modelName) &&
    isText(value.provenance.modelVersion) &&
    isText(value.provenance.inputBasis) &&
    Array.isArray(value.provenance.sources) &&
    value.provenance.sources.every(
      (source) => isRecord(source) && isText(source.reference) && isText(source.basis),
    ) &&
    isRunoff(value.runoff) &&
    (value.locationId === undefined || isText(value.locationId)) &&
    (value.eventId === undefined || isText(value.eventId)) &&
    (value.bgiTreatment === undefined ||
      (isRecord(value.bgiTreatment) &&
        isRange(value.bgiTreatment.treatedRunoffFraction) &&
        isRange(value.bgiTreatment.retainedPollutantFraction) &&
        isText(value.bgiTreatment.basis)))
  );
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
  return (
    isRecord(value) &&
    [
      'id',
      'version',
      'assay_name',
      'effect_endpoint',
      'method',
      'input_name',
      'input_unit',
      'output_unit',
    ].every((key) => isText(value[key])) &&
    isRecord(value.input_range) &&
    isNumber(value.input_range.minimum) &&
    isNumber(value.input_range.maximum) &&
    (value.calibration === undefined ||
      (isRecord(value.calibration) && isText(value.calibration.provenance)))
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
