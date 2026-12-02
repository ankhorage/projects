import type { Capability } from '@ankhorage/contracts/capability';

/*** Publish media, validation, preview, and analytics descriptors for the Social Manager host. */
const descriptors: readonly (readonly [Capability['id'], 'read' | 'write', string, string])[] = [
  [
    'projects.social.media.upload',
    'write',
    'Upload social media',
    'Persist immutable caller-owned social media content.',
  ],
  [
    'projects.social.media.list',
    'read',
    'List social media',
    'List immutable social media metadata in the authenticated caller scope.',
  ],
  [
    'projects.social.media.read',
    'read',
    'Read social media',
    'Read one immutable social media metadata record.',
  ],
  [
    'projects.social.media.remove',
    'write',
    'Remove social media',
    'Remove unreferenced immutable social media content.',
  ],
  [
    'projects.social.capabilities.read',
    'read',
    'Read social capability',
    'Read the authenticated destination provider capability.',
  ],
  [
    'projects.social.content.validate',
    'write',
    'Validate social content',
    'Validate an immutable social draft destination against provider constraints.',
  ],
  [
    'projects.social.preview.prepare',
    'write',
    'Prepare social preview',
    'Prepare a validated redaction-safe social publication preview.',
  ],
  [
    'projects.social.analytics.capabilities',
    'read',
    'Read social analytics capabilities',
    'Read provider-native availability for social analytics metrics.',
  ],
  [
    'projects.social.analytics.retrieve',
    'write',
    'Retrieve social analytics',
    'Retrieve provider-native social analytics observations.',
  ],
];

/*** Publish the materialized media, validation, preview, and analytics descriptors. */
export const SOCIAL_MANAGER_MEDIA_ANALYTICS_CAPABILITIES = descriptors.map(
  createSocialManagerCapability,
);

/*** Materialize one immutable Social Manager descriptor from its canonical local declaration. */
function createSocialManagerCapability([id, access, label, description]: readonly [
  Capability['id'],
  'read' | 'write',
  string,
  string,
]): Capability {
  return {
    id,
    owner: '@ankhorage/projects',
    access: [access],
    binding: { kind: 'action', bindableAs: ['target'] },
    label,
    description,
  };
}
