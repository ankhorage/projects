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

/*** Declare one host operation, including caller-safe validation and failure projections. */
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
    ...(id === UWM_HOST_OPERATIONS.upload.id
      ? { validationError: uwmValidationError(['invalid_file']) }
      : id === UWM_HOST_OPERATIONS.environmentalRetrieve.id
        ? { validationError: uwmValidationError(['invalid_source_selection']) }
        : id === UWM_HOST_OPERATIONS.nawaRecord.id ||
            id === UWM_HOST_OPERATIONS.environmentalRecord.id
          ? { validationError: uwmValidationError(['invalid_source_record_selection']) }
          : id === UWM_HOST_OPERATIONS.labImport.id
            ? {
                validationError: uwmValidationError(['invalid_file', 'import_rejected']),
                failureDetail: uwmLabImportFailureDetail(),
              }
            : id === UWM_HOST_OPERATIONS.metadataExchange.id
              ? { validationError: uwmValidationError(['invalid_profile']) }
              : id === UWM_HOST_OPERATIONS.radarRetrieve.id ||
                  id === UWM_HOST_OPERATIONS.radarRecord.id
                ? { validationError: uwmValidationError(['invalid_radar_request']) }
                : id === UWM_HOST_OPERATIONS.metadataImport.id
                  ? {
                      validationError: uwmValidationError(['invalid_metadata_import']),
                      failureDetail: uwmMetadataImportFailureDetail(),
                    }
                  : {}),
    ...(query === undefined
      ? {}
      : {
          request: {
            parameters: query.map((name) => ({
              location: 'query' as const,
              name,
              required:
                id !== UWM_HOST_OPERATIONS.metadataExchange.id ||
                name === 'profile' ||
                name === 'version',
              schema: { type: 'string' as const },
            })),
          },
        }),
  };
}

/*** Declare the exact HTTP 400 error codes callers may surface from a host response. */
function uwmValidationError(codes: readonly string[]) {
  return { codePath: 'error.code', codes };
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

/*** Declare bounded caller-safe outcomes for each metadata import failure status. */
function uwmMetadataImportFailureDetail(): NonNullable<DataOperationConfig['failureDetail']> {
  const outcomes = {
    name: 'outcomes',
    path: 'data.outcomes',
    type: 'outcome-array' as const,
    maxItems: 200,
    statuses: [
      'created',
      'reconciled',
      'conflict',
      'unresolved',
      'incomplete',
      'unknown',
      'unattempted',
    ],
    codes: [
      'operation_unavailable',
      'identity_body_mismatch',
      'relationship_not_found',
      'not_visible',
      'ambiguous_identity',
      'identity_conflict',
      'write_unconfirmed',
      'write_rejected',
    ],
  };
  return {
    codePath: 'error.code',
    cases: [409, 422, 500].map((status) => ({
      status,
      code: 'metadata_import_incomplete',
      details: [outcomes],
    })),
  };
}
