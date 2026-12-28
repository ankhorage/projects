import type { Capability } from '@ankhorage/contracts/capability';

/*** Publish the canonical descriptors for trusted Urban Water Monitor operations. */
export const UWM_CAPABILITIES = [
  {
    id: 'projects.uwm.files.upload',
    owner: '@ankhorage/projects',
    access: ['write'],
    binding: { kind: 'action', bindableAs: ['target'] },
    label: 'Upload scientific file',
    description: 'Store one bounded private photo or file and return its stable reference.',
  },
  {
    id: 'projects.uwm.files.download',
    owner: '@ankhorage/projects',
    access: ['read'],
    binding: { kind: 'storage', bindableAs: ['target'] },
    label: 'Download scientific file',
    description: 'Sign a private file referenced by a record visible to the caller.',
  },
  {
    id: 'projects.uwm.lab.import',
    owner: '@ankhorage/projects',
    access: ['write'],
    binding: { kind: 'action', bindableAs: ['target'] },
    label: 'Import laboratory results',
    description: 'Import laboratory results from a CSV or XLSX file.',
  },
  {
    id: 'projects.uwm.science.export',
    owner: '@ankhorage/projects',
    access: ['read'],
    binding: { kind: 'storage', bindableAs: ['target'] },
    label: 'Export scientific records',
    description: 'Export visible raw or normalized scientific records as CSV or XLSX.',
  },
  {
    id: 'projects.uwm.scientific-metadata.exchange',
    owner: '@ankhorage/projects',
    access: ['read'],
    binding: { kind: 'storage', bindableAs: ['target'] },
    label: 'Exchange scientific metadata',
    description: 'Exchange visible UWM scientific metadata using the published versioned profile.',
  },
  {
    id: 'projects.uwm.scientific-metadata.import',
    owner: '@ankhorage/projects',
    access: ['write'],
    binding: { kind: 'action', bindableAs: ['target'] },
    label: 'Reconcile scientific metadata',
    description:
      'Reconcile bounded scientific metadata through visible declared UWM entity operations.',
  },
  {
    id: 'projects.uwm.events.candidates',
    owner: '@ankhorage/projects',
    access: ['invoke'],
    binding: { kind: 'action', bindableAs: ['target'] },
    label: 'Derive event candidates',
    description: 'Derive unsaved event candidates from visible records with explicit rules.',
  },
  {
    id: 'projects.uwm.events.evidence',
    owner: '@ankhorage/projects',
    access: ['invoke'],
    binding: { kind: 'action', bindableAs: ['target'] },
    label: 'Assess event evidence',
    description: 'State the recorded evidence and sampling priorities of one event.',
  },
  {
    id: 'projects.uwm.measurements.compare',
    owner: '@ankhorage/projects',
    access: ['invoke'],
    binding: { kind: 'action', bindableAs: ['target'] },
    label: 'Compare model estimates with measurements',
    description: 'Set visible model estimates beside comparable measurements.',
  },
] as const satisfies readonly Capability[];
