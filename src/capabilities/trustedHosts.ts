import type { Capability } from '@ankhorage/contracts/capability';

import { UWM_CAPABILITIES } from './uwm.js';
import { UWM_SCIENCE_OPERATION_CAPABILITIES } from './uwmScienceOperations.js';
import { ZEFIX_CAPABILITIES } from './zefix.js';

/*** Collect the descriptors of the trusted project hosts. */
export const TRUSTED_HOST_CAPABILITIES = [
  ...ZEFIX_CAPABILITIES,
  ...UWM_CAPABILITIES,
  ...UWM_SCIENCE_OPERATION_CAPABILITIES,
] as const satisfies readonly Capability[];
