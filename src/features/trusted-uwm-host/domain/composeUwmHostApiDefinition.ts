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
          operations.map((operation): [string, DataOperationConfig] => [
            operation.id,
            createUwmHostOperationConfig(operation),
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

/*** Declare one host operation, including the laboratory import's caller-safe failure projection. */
function createUwmHostOperationConfig(
  operation: (typeof UWM_HOST_OPERATIONS)[keyof typeof UWM_HOST_OPERATIONS],
): DataOperationConfig {
  const { id, intent, method, path, query } = operation;
  return {
    id,
    intent,
    method,
    path,
    protocol: 'http',
    ...(id === UWM_HOST_OPERATIONS.labImport.id
      ? { failureDetail: uwmLabImportFailureDetail() }
      : {}),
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
  };
}

/*** Declare the exact numeric failure details safe for a laboratory import caller to receive. */
function uwmLabImportFailureDetail() {
  return {
    codePath: 'error.code',
    cases: [
      {
        status: 400,
        code: 'import_rejected',
        details: [
          { name: 'rejectedRows', path: 'error.rejected_rows', type: 'integer-array' as const },
        ],
      },
      {
        status: 500,
        code: 'import_incomplete',
        details: [
          { name: 'importedCount', path: 'error.imported_count', type: 'integer' as const },
          { name: 'failedRow', path: 'error.failed_row', type: 'integer' as const },
        ],
      },
    ],
  };
}
