import type { Capability } from '@ankhorage/contracts/capability';

/*** Publish the canonical descriptors for trusted Zefix operations. */
export const ZEFIX_CAPABILITIES = [
  {
    id: 'projects.zefix.search',
    owner: '@ankhorage/projects',
    access: ['read'],
    binding: { kind: 'action', bindableAs: ['target'] },
    label: 'Search Zefix companies',
    description: 'Search curated Zefix company data through a trusted project host.',
  },
  {
    id: 'projects.zefix.get-by-uid',
    owner: '@ankhorage/projects',
    access: ['read'],
    binding: { kind: 'action', bindableAs: ['target'] },
    label: 'Read a Zefix company by UID',
    description: 'Read curated Zefix company data through a trusted project host.',
  },
  {
    id: 'projects.zefix.legal-forms.list',
    owner: '@ankhorage/projects',
    access: ['read'],
    binding: { kind: 'action', bindableAs: ['target'] },
    label: 'List Zefix legal forms',
    description: 'List curated Zefix legal-form data through a trusted project host.',
  },
] as const satisfies readonly Capability[];
