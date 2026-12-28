import type { ApiHandlerResponse, ApiRequest, ApiResponse } from '@ankhorage/api';
import type { DbFieldDefinition } from '@ankhorage/contracts/db';

import type { UwmCaller } from './uwm.js';

/** Internal view the host operations have of the authorized runtime. */
export interface UwmHostContext {
  readonly fieldsOf: (operationId: string) => readonly DbFieldDefinition[];
  readonly hasOperation: (operationId: string) => boolean;
  readonly invokeAsync: (
    caller: UwmCaller,
    request: Readonly<{ operationId: string }> &
      Partial<Pick<ApiRequest, 'body' | 'headers' | 'params' | 'query'>>,
    options?: Readonly<{ dryRun?: boolean }>,
  ) => Promise<ApiResponse>;
  readonly isGranted: (caller: UwmCaller, operationId: string) => boolean;
  readonly listOperationsWithField: (field: string) => readonly string[];
}

/** Host operation handlers keyed by operation id. */
export type UwmHostHandlers = Readonly<
  Record<
    string,
    (request: ApiRequest, caller: UwmCaller) => ApiHandlerResponse | Promise<ApiHandlerResponse>
  >
>;
