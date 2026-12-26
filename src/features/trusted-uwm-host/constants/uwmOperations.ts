import type { DataOperationIntent, DataOperationMethod } from '@ankhorage/contracts/data';

/*** Declare the public host operations. Each operation id equals its capability id. */
export const UWM_HOST_OPERATIONS: Readonly<
  Record<
    | 'compare'
    | 'download'
    | 'eventCandidates'
    | 'eventEvidence'
    | 'labImport'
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
});
