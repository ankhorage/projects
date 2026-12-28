/*** Map each published profile requirement to the existing UWM entity fields. */
export function uwmScientificMetadataProfileFields(id: string): readonly string[] {
  return (
    new Map<string, readonly string[]>([
      ['variable.canonical_id', ['canonical_id']],
      ['variable.alternative_identifier', ['identifier', 'external_id']],
      ['variable.sample_medium', ['sample_medium', 'matrix']],
      ['value.unit', ['unit', 'default_unit']],
      ['site.provider_identifier', ['provider', 'external_id', 'source_id']],
      ['site.coordinates_and_crs', ['latitude', 'longitude', 'coordinate_reference_system']],
      ['site.context_period', ['valid_from', 'valid_to']],
      ['method.version', ['version']],
      ['method.composite_and_preparation', ['composite_semantics', 'sample_preparation']],
      ['result.lod_loq_reporting_limit', ['lod', 'loq', 'reporting_limit']],
      [
        'observation.site_variable_device_time',
        ['location_id', 'variable_id', 'sensor_deployment_id', 'measured_at'],
      ],
      ['dataset.doi_version_project_qa', ['doi', 'version', 'project', 'qa_documentation_url']],
      ['record.value_state', ['value_state']],
      ['record.raw_value_provenance_correction', ['raw_value', 'provenance', 'supersedes_id']],
      ['record.measured_modelled_distinction', ['evidence_class', 'model_name']],
    ]).get(id) ?? []
  );
}
