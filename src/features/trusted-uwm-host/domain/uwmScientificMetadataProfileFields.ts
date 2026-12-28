/** One published requirement evaluated against one real profile resource, never a flattened list. */
export type UwmScientificMetadataRequirement = Readonly<{
  fields: readonly string[];
  resources: readonly string[];
}>;

const requirements: Readonly<Record<string, UwmScientificMetadataRequirement>> = {
  'variable.canonical_id': { resources: ['scientific_variable'], fields: ['canonical_id'] },
  'variable.alternative_identifier': {
    resources: ['variable_identifier'],
    fields: ['provider', 'identifier'],
  },
  'variable.sample_medium': { resources: ['scientific_variable'], fields: ['sample_medium'] },
  'value.unit': {
    resources: ['environmental_observation', 'lab_result', 'bioassay_result', 'model_estimate'],
    fields: ['unit'],
  },
  'site.provider_identifier': {
    resources: ['site_identifier'],
    fields: ['provider', 'external_id'],
  },
  'site.coordinates_and_crs': {
    resources: ['site_context'],
    fields: ['latitude', 'longitude', 'coordinate_reference_system'],
  },
  'site.context_period': { resources: ['site_context'], fields: ['valid_from'] },
  'method.version': { resources: ['scientific_method'], fields: ['version'] },
  'method.composite_and_preparation': {
    resources: ['scientific_method'],
    fields: ['composite_semantics', 'sample_preparation'],
  },
  'result.lod_loq_reporting_limit': {
    resources: ['lab_result', 'bioassay_result'],
    fields: ['lod', 'loq', 'reporting_limit'],
  },
  'observation.site_variable_device_time': {
    resources: ['environmental_observation'],
    fields: ['location_id', 'variable_id', 'sensor_deployment_id', 'measured_at'],
  },
  'dataset.doi_version_project_qa': {
    resources: ['source_dataset'],
    fields: ['doi', 'version', 'project', 'qa_documentation_url'],
  },
  'record.value_state': {
    resources: ['environmental_observation', 'lab_result', 'bioassay_result'],
    fields: ['value_state'],
  },
  'record.raw_value_provenance_correction': {
    resources: ['environmental_observation', 'lab_result', 'bioassay_result'],
    fields: ['raw_value', 'provenance', 'supersedes_id'],
  },
  'record.measured_modelled_distinction': {
    resources: ['environmental_observation', 'model_estimate'],
    fields: ['evidence_class'],
  },
};

/*** Return the actual linked resource subjects and fields for one published profile requirement. */
export function uwmScientificMetadataProfileFields(id: string): UwmScientificMetadataRequirement {
  return new Map(Object.entries(requirements)).get(id) ?? { resources: [], fields: [] };
}
