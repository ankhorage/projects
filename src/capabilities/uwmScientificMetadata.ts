import type { Capability } from '@ankhorage/contracts/capability';

/*** Publish the additive UWM scientific metadata exchange capability descriptors. */
export const UWM_SCIENTIFIC_METADATA_CAPABILITIES = [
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
] as const satisfies readonly Capability[];
