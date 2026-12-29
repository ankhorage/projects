import type { Capability } from '@ankhorage/contracts/capability';

/*** Publish separately granted official-source discovery and retrieval. */
export const UWM_ENVIRONMENTAL_SOURCE_CAPABILITIES = [
  {
    id: 'projects.uwm.sources.record',
    owner: '@ankhorage/projects',
    access: ['write'],
    binding: { kind: 'action', bindableAs: ['target'] },
    label: 'Reconcile official source observations',
    description:
      'Explicitly reconcile supported measured source rows through visible UWM entities.',
  },
  {
    id: 'projects.uwm.sources.retrieve',
    owner: '@ankhorage/projects',
    access: ['read'],
    binding: { kind: 'action', bindableAs: ['target'] },
    label: 'Retrieve official environmental source',
    description: 'Retrieve a bounded, classified result from a configured official provider.',
  },
  {
    id: 'projects.uwm.nawa-trend.record',
    owner: '@ankhorage/projects',
    access: ['write'],
    binding: { kind: 'action', bindableAs: ['target'] },
    label: 'Reconcile NAWA Trend observations',
    description: 'Reconcile evaluated NAWA Trend rows through visible UWM entity operations.',
  },
] as const satisfies readonly Capability[];
