import type { UwmCaller, UwmRecord } from '../../../types/uwm.js';
import type { UwmHostContext } from '../../../types/uwmHost.js';
import { UWM_HOST_OPERATIONS } from '../constants/uwmOperations.js';

/*** Re-fetch the selected provider data through the separately granted read operation. */
export async function retrieveUwmSourceForRecordAsync(
  context: UwmHostContext,
  caller: UwmCaller,
  selection: UwmRecord,
) {
  return context.invokeAsync(caller, {
    operationId: UWM_HOST_OPERATIONS.environmentalRetrieve.id,
    body: selection,
  });
}
