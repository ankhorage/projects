import { type ApiRequest, type ApiRuntime } from '@ankhorage/api';
import { registerFastifyApiAsync } from '@ankhorage/api-fastify';

import type {
  CreateTrustedUwmHostInput,
  TrustedUwmHost,
  UwmCaller,
  UwmScope,
} from '../../../types/uwm.js';
import type { UwmHostHandlers } from '../../../types/uwmHost.js';
import { createUwmPrivateFiles } from '../adapters/createUwmPrivateFiles.js';
import { composeUwmHostApiDefinition } from '../domain/composeUwmHostApiDefinition.js';
import { withUwmServerGeneratedFields } from '../domain/withUwmServerGeneratedFields.js';
import { uwmResponse } from '../utils/uwmResponse.js';

import { createUwmContextOperation } from './createUwmContextOperation.js';
import { createUwmDispatch } from './createUwmDispatch.js';
import { createUwmEnvironmentalRecordOperation } from './createUwmEnvironmentalRecordOperation.js';
import { createUwmEnvironmentalSourceOperations } from './createUwmEnvironmentalSourceOperations.js';
import { createUwmEventOperations } from './createUwmEventOperations.js';
import { createUwmFileOperations } from './createUwmFileOperations.js';
import { createUwmLabImportOperation } from './createUwmLabImportOperation.js';
import { createUwmNawaRecordOperation } from './createUwmNawaRecordOperation.js';
import { createUwmRadarOperations } from './createUwmRadarOperations.js';
import { createUwmScienceExportOperation } from './createUwmScienceExportOperation.js';
import { createUwmScienceOperations } from './createUwmScienceOperations.js';
import { createUwmScientificMetadataOperations } from './createUwmScientificMetadataOperations.js';

/***
 * Compose the Urban Water Monitor database and host operations for one project scope. Every request
 * is authenticated, matched against the scope and explicit role grants, restricted to visible
 * records and executed by the canonical authorized API runtime.
 */
export function createTrustedUwmHost(input: CreateTrustedUwmHostInput): TrustedUwmHost {
  const scope = Object.freeze({ ...input.scope });
  if ([input.appId, scope.tenantId, scope.projectId, scope.environmentId].some(isBlank)) {
    throw new Error('Urban Water Monitor host identity is incomplete.');
  }
  const definition = composeUwmHostApiDefinition(input.definition);
  const dataSources = withUwmServerGeneratedFields(input.dataSources);
  const files = createUwmPrivateFiles(input.files, scope);
  const handlers: Record<string, UwmHostHandlers[string]> = {};
  const context = createUwmDispatch(input, definition, dataSources, handlers, (uri) =>
    files.owns(uri),
  );
  Object.assign(
    handlers,
    createUwmContextOperation(input, context.host),
    createUwmFileOperations(context.host, files),
    createUwmLabImportOperation(context.host, files),
    createUwmScienceExportOperation(context.host),
    createUwmEventOperations(context.host, input.eventRules),
    createUwmScienceOperations(context.host),
    createUwmScientificMetadataOperations(context.host),
    createUwmEnvironmentalSourceOperations(input.environmental),
    createUwmEnvironmentalRecordOperation(context.host),
    createUwmNawaRecordOperation(context.host),
    createUwmRadarOperations(context.host, input.radar),
  );
  const runtime: ApiRuntime = {
    ...context.declared,
    dispatchAsync: async (request) => {
      if (!context.declared.getBinding(request.operationId)) {
        return uwmResponse(404, 'operation_not_found');
      }
      const caller = await authenticateAsync(input, scope, request);
      if (!caller) return uwmResponse(403, 'forbidden');
      try {
        return await context.dispatchAsync(caller, request);
      } catch {
        // Never hand an adapter or policy failure's details to the transport.
        return uwmResponse(500, 'handler_failed');
      }
    },
  };
  return {
    runtime,
    registerFastifyAsync: (server, options) => registerFastifyApiAsync(server, runtime, options),
  };
}

/*** Accept only an identified caller of exactly this project scope. */
async function authenticateAsync(
  input: CreateTrustedUwmHostInput,
  scope: UwmScope,
  request: ApiRequest,
): Promise<undefined | UwmCaller> {
  try {
    const caller = await input.authenticateCallerAsync(request);
    return caller !== undefined &&
      !isBlank(caller.actorId) &&
      caller.tenantId === scope.tenantId &&
      caller.projectId === scope.projectId &&
      caller.environmentId === scope.environmentId
      ? Object.freeze({ ...caller, roles: [...caller.roles] })
      : undefined;
  } catch {
    return undefined;
  }
}

/*** Treat missing identity parts as absent. */
function isBlank(value: unknown): boolean {
  return typeof value !== 'string' || value.trim().length === 0;
}
