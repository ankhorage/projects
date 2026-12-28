import type { Capability } from '@ankhorage/contracts/capability';

/*** Publish additive UWM science-operation descriptors without changing the seven-capability baseline. */
export const UWM_SCIENCE_OPERATION_CAPABILITIES = [
  {
    id: 'projects.uwm.scenarios.calculate',
    owner: '@ankhorage/projects',
    access: ['invoke'],
    binding: { kind: 'action', bindableAs: ['target'] },
    label: 'Calculate pollutant-load scenario',
    description:
      'Calculate one documented pollutant-load scenario using the published scientific rule.',
  },
  {
    id: 'projects.uwm.scenarios.compare',
    owner: '@ankhorage/projects',
    access: ['invoke'],
    binding: { kind: 'action', bindableAs: ['target'] },
    label: 'Compare pollutant-load scenarios',
    description: 'Compare documented baseline and changed-event pollutant-load scenarios.',
  },
  {
    id: 'projects.uwm.effects.predict',
    owner: '@ankhorage/projects',
    access: ['invoke'],
    binding: { kind: 'action', bindableAs: ['target'] },
    label: 'Predict calibrated effect',
    description:
      'Evaluate an explicit versioned calibrated effect model without inferring calibration.',
  },
  {
    id: 'projects.uwm.effects.compare',
    owner: '@ankhorage/projects',
    access: ['invoke'],
    binding: { kind: 'action', bindableAs: ['target'] },
    label: 'Compare bioassay and model effect',
    description: 'Compare visible measured bioassays and modelled effect estimates.',
  },
  {
    id: 'projects.uwm.effects.bgi.compare',
    owner: '@ankhorage/projects',
    access: ['invoke'],
    binding: { kind: 'action', bindableAs: ['target'] },
    label: 'Compare BGI bioassays',
    description: 'Compare visible paired BGI bioassay measurements.',
  },
] as const satisfies readonly Capability[];
