import type { Capability } from '@ankhorage/contracts/capability';

/*** Publish static draft and active-content descriptors for the Social Manager host. */
export const SOCIAL_MANAGER_DRAFT_CAPABILITIES = [
  {
    id: 'projects.social.drafts.create',
    owner: '@ankhorage/projects',
    access: ['write'],
    binding: { kind: 'action', bindableAs: ['target'] },
    label: 'Create social draft',
    description: 'Create the first immutable social draft revision.',
  },
  {
    id: 'projects.social.drafts.list',
    owner: '@ankhorage/projects',
    access: ['read'],
    binding: { kind: 'action', bindableAs: ['target'] },
    label: 'List social drafts',
    description: 'List current drafts in an authenticated project scope.',
  },
  {
    id: 'projects.social.content.list',
    owner: '@ankhorage/projects',
    access: ['read'],
    binding: { kind: 'action', bindableAs: ['target'] },
    label: 'List social content',
    description: 'List current drafts and caller-owned publication runs as flat content rows.',
  },
  {
    id: 'projects.social.drafts.read',
    owner: '@ankhorage/projects',
    access: ['read'],
    binding: { kind: 'action', bindableAs: ['target'] },
    label: 'Read social draft',
    description: 'Read the current draft revision in an authenticated project scope.',
  },
  {
    id: 'projects.social.drafts.update',
    owner: '@ankhorage/projects',
    access: ['write'],
    binding: { kind: 'action', bindableAs: ['target'] },
    label: 'Update social draft',
    description: 'Append a new draft revision using an expected revision number.',
  },
  {
    id: 'projects.social.drafts.delete',
    owner: '@ankhorage/projects',
    access: ['write'],
    binding: { kind: 'action', bindableAs: ['target'] },
    label: 'Delete social draft',
    description: 'Remove an eligible draft from the active content projection.',
  },
] as const satisfies readonly Capability[];
