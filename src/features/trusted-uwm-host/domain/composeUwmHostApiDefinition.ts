import type { Capability } from '@ankhorage/contracts/capability';
import type {
  DataOperationConfig,
  InternalApiOperationHandlerDeclaration,
  InternalRestApiDefinition,
} from '@ankhorage/contracts/data';

import { UWM_HOST_OPERATIONS } from '../constants/uwmOperations.js';

/*** Add the declared host operations to the Urban Water Monitor internal database API. */
export function composeUwmHostApiDefinition(
  definition: InternalRestApiDefinition,
): InternalRestApiDefinition {
  const operations = Object.values(UWM_HOST_OPERATIONS);
  return {
    ...definition,
    endpoints: {
      ...definition.endpoints,
      uwm_host: {
        id: 'uwm_host',
        kind: 'http',
        path: '/host',
        operations: Object.fromEntries(
          operations.map(({ id, intent, method, path, query }): [string, DataOperationConfig] => [
            id,
            {
              id,
              intent,
              method,
              path,
              protocol: 'http',
              ...(query === undefined
                ? {}
                : {
                    request: {
                      parameters: query.map((name) => ({
                        location: 'query' as const,
                        name,
                        required: true,
                        schema: { type: 'string' as const },
                      })),
                    },
                  }),
            },
          ]),
        ),
      },
    },
    handlers: {
      ...definition.handlers,
      ...Object.fromEntries(
        operations.map(({ id }): [string, InternalApiOperationHandlerDeclaration] => [
          id,
          { operationId: id, capability: id as Capability['id'] },
        ]),
      ),
    },
  };
}
