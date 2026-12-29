import type { DataOperationIntent, DataOperationMethod } from '@ankhorage/contracts/data';

/*** Declare the public host operations. Each operation id equals its capability id. */
export const UWM_HOST_OPERATIONS: Readonly<
  Record<
    | 'compare'
    | 'contextRead'
    | 'download'
    | 'effectBgiCompare'
    | 'effectCompare'
    | 'effectPredict'
    | 'environmentalRecord'
    | 'environmentalRetrieve'
    | 'eventCandidates'
    | 'eventEvidence'
    | 'labImport'
    | 'metadataExchange'
    | 'metadataImport'
    | 'nawaRecord'
    | 'radarRecord'
    | 'radarRetrieve'
    | 'scenarioCalculate'
    | 'scenarioCompare'
    | 'scienceExport'
    | 'upload',
    Readonly<{
      id: string;
      intent: DataOperationIntent;
      method: DataOperationMethod;
      path: string;
      query?: readonly string[];
    }>
  >
> = Object.freeze({
  contextRead: {
    id: 'projects.uwm.context.read',
    intent: 'read',
    method: 'GET',
    path: '/context',
  },
  upload: { id: 'projects.uwm.files.upload', intent: 'create', method: 'POST', path: '/files' },
  download: {
    id: 'projects.uwm.files.download',
    intent: 'read',
    method: 'GET',
    path: '/files',
    query: ['uri'],
  },
  labImport: {
    id: 'projects.uwm.lab.import',
    intent: 'create',
    method: 'POST',
    path: '/lab-imports',
  },
  scienceExport: {
    id: 'projects.uwm.science.export',
    intent: 'read',
    method: 'GET',
    path: '/exports',
    query: ['resource', 'format', 'representation'],
  },
  metadataExchange: {
    id: 'projects.uwm.scientific-metadata.exchange',
    intent: 'read',
    method: 'GET',
    path: '/scientific-metadata',
    query: ['profile', 'version', 'dataset_id', 'site_id', 'time_start', 'time_end'],
  },
  metadataImport: {
    id: 'projects.uwm.scientific-metadata.import',
    intent: 'create',
    method: 'POST',
    path: '/scientific-metadata',
  },
  environmentalRetrieve: {
    id: 'projects.uwm.sources.retrieve',
    intent: 'read',
    method: 'POST',
    path: '/sources/retrieve',
  },
  environmentalRecord: {
    id: 'projects.uwm.sources.record',
    intent: 'create',
    method: 'POST',
    path: '/sources/record',
  },
  nawaRecord: {
    id: 'projects.uwm.nawa-trend.record',
    intent: 'create',
    method: 'POST',
    path: '/sources/nawa-trend/record',
  },
  radarRetrieve: {
    id: 'projects.uwm.radar.retrieve',
    intent: 'read',
    method: 'POST',
    path: '/radar/retrieve',
  },
  radarRecord: {
    id: 'projects.uwm.radar.record',
    intent: 'create',
    method: 'POST',
    path: '/radar/record',
  },
  eventCandidates: {
    id: 'projects.uwm.events.candidates',
    intent: 'action',
    method: 'POST',
    path: '/event-candidates',
  },
  eventEvidence: {
    id: 'projects.uwm.events.evidence',
    intent: 'action',
    method: 'POST',
    path: '/event-evidence',
  },
  compare: {
    id: 'projects.uwm.measurements.compare',
    intent: 'action',
    method: 'POST',
    path: '/measurement-comparisons',
  },
  scenarioCalculate: {
    id: 'projects.uwm.scenarios.calculate',
    intent: 'action',
    method: 'POST',
    path: '/scenarios',
  },
  scenarioCompare: {
    id: 'projects.uwm.scenarios.compare',
    intent: 'action',
    method: 'POST',
    path: '/scenario-comparisons',
  },
  effectPredict: {
    id: 'projects.uwm.effects.predict',
    intent: 'action',
    method: 'POST',
    path: '/effect-predictions',
  },
  effectCompare: {
    id: 'projects.uwm.effects.compare',
    intent: 'action',
    method: 'POST',
    path: '/effect-comparisons',
  },
  effectBgiCompare: {
    id: 'projects.uwm.effects.bgi.compare',
    intent: 'action',
    method: 'POST',
    path: '/bgi-effect-comparisons',
  },
});
