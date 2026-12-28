import type { Capability } from '@ankhorage/contracts/capability';

/*** Publish the separately granted trusted radar retrieval and recording capabilities. */
export const UWM_RADAR_CAPABILITIES = [
  {
    id: 'projects.uwm.radar.retrieve',
    owner: '@ankhorage/projects',
    access: ['read'],
    binding: { kind: 'action', bindableAs: ['target'] },
    label: 'Retrieve radar precipitation',
    description: 'Sample official MeteoSwiss radar assets at an authorized monitoring location.',
  },
  {
    id: 'projects.uwm.radar.record',
    owner: '@ankhorage/projects',
    access: ['write'],
    binding: { kind: 'action', bindableAs: ['target'] },
    label: 'Record radar precipitation',
    description:
      'Retrieve and explicitly store normalized radar observations from a verified dataset.',
  },
] as const satisfies readonly Capability[];
