import type { CreateTrustedUwmHostInput } from '../../../types/uwm.js';
import type { UwmHostContext, UwmHostHandlers } from '../../../types/uwmHost.js';
import { UWM_HOST_OPERATIONS } from '../constants/uwmOperations.js';

/*** Return only server-confirmed scope and roles with active declared grants. */
export function createUwmContextOperation(
  input: CreateTrustedUwmHostInput,
  context: UwmHostContext,
): UwmHostHandlers {
  const grants = new Map(Object.entries(input.roleGrants));
  return {
    [UWM_HOST_OPERATIONS.contextRead.id]: (_request, caller) => ({
      body: {
        data: {
          projectId: input.scope.projectId,
          environmentId: input.scope.environmentId,
          roles: [...new Set(caller.roles)].filter((role) =>
            grants.get(role)?.some((operationId) => context.hasOperation(operationId)),
          ),
        },
      },
    }),
  };
}
