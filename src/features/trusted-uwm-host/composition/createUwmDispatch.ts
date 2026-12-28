import {
  type ApiHandler,
  type ApiOperationBinding,
  type ApiRequest,
  type ApiResponse,
  type ApiRuntime,
  composeAuthorizedApiRuntime,
  type ComposeAuthorizedApiRuntimeOptions,
} from '@ankhorage/api';
import type {
  DatabaseDataSourceConfig,
  InternalRestApiDefinition,
} from '@ankhorage/contracts/data';
import type { DbCollectionDefinition } from '@ankhorage/contracts/db';

import { UWM_CAPABILITIES } from '../../../capabilities/uwm.js';
import { UWM_ENVIRONMENTAL_SOURCE_CAPABILITIES } from '../../../capabilities/uwmEnvironmentalSources.js';
import { UWM_RADAR_CAPABILITIES } from '../../../capabilities/uwmRadar.js';
import { UWM_SCIENCE_OPERATION_CAPABILITIES } from '../../../capabilities/uwmScienceOperations.js';
import { UWM_SCIENTIFIC_METADATA_CAPABILITIES } from '../../../capabilities/uwmScientificMetadata.js';
import type { CreateTrustedUwmHostInput, UwmCaller, UwmRecord } from '../../../types/uwm.js';
import type { UwmHostContext, UwmHostHandlers } from '../../../types/uwmHost.js';
import { createUwmScopedDbAdapter } from '../adapters/createUwmScopedDbAdapter.js';
import { prepareUwmWriteAsync } from '../application/prepareUwmWriteAsync.js';
import { uwmResponse } from '../utils/uwmResponse.js';

/***
 * Bind the one invocation path shared by incoming requests and the host operations themselves:
 * role grant, write authorization, then the canonical runtime restricted to visible records.
 */
export function createUwmDispatch(
  input: CreateTrustedUwmHostInput,
  definition: InternalRestApiDefinition,
  dataSources: Readonly<Record<string, DatabaseDataSourceConfig>>,
  handlers: UwmHostHandlers,
  ownsFile: (uri: string) => boolean,
) {
  const access = createAccess(input);
  const compose = createComposer(input, dataSources, handlers, access);
  // Composing everything once, with no caller, rejects a broken declaration before any request.
  const declared = compose(definition, undefined, false);
  const bindings = new Map(declared.bindings.map((binding) => [binding.operationId, binding]));

  const dispatchAsync = async (
    caller: UwmCaller,
    request: ApiRequest,
    dryRun = false,
  ): Promise<ApiResponse> => {
    const binding = bindings.get(request.operationId);
    if (!binding || !access.isGranted(caller, request.operationId)) {
      return uwmResponse(403, 'forbidden');
    }
    const dataSource = dataSourceOf(dataSources, binding);
    let { body } = request;
    if (dataSource && ['create', 'update'].includes(binding.operation.intent)) {
      const prepared = await prepareUwmWriteAsync({
        actorId: caller.actorId,
        binding,
        body,
        dataSource,
        ownsFile,
        canWriteAsync: (collection, record) =>
          access.isVisibleAsync(caller, collection, record, 'write'),
        readRecordAsync: (collection, id) =>
          readVisibleAsync(input, access, caller, {
            collection,
            definition: new Map(Object.entries(dataSource.collections ?? {})).get(collection),
            id,
          }),
      });
      if ('response' in prepared) return prepared.response;
      ({ body } = prepared);
    }
    return compose(restrict(definition, binding), caller, dryRun).dispatchAsync({
      ...request,
      ...(body === undefined ? {} : { body }),
    });
  };

  const host = createHostContext(access.isGranted, declared, dataSources, dispatchAsync);
  return { declared, dispatchAsync, host };
}

/*** Find the data source of a database operation; host operations have none. */
function dataSourceOf(
  dataSources: Readonly<Record<string, DatabaseDataSourceConfig>>,
  binding: ApiOperationBinding,
): DatabaseDataSourceConfig | undefined {
  const target = binding.operation.database;
  return target ? new Map(Object.entries(dataSources)).get(target.dataSourceId) : undefined;
}

/*** Decide role grants and record visibility; every failure denies. */
function createAccess(input: CreateTrustedUwmHostInput) {
  // A map only knows the listed roles, so inherited object keys grant nothing.
  const grants = new Map(Object.entries(input.roleGrants));
  return {
    isGranted: (caller: UwmCaller, operationId: string) =>
      caller.roles.some((role) => grants.get(role)?.includes(operationId) === true),
    isVisibleAsync: async (
      caller: UwmCaller,
      collection: string,
      record: UwmRecord,
      access: 'read' | 'write',
    ) => {
      try {
        return await input.isRecordVisibleAsync({ access, caller, collection, record });
      } catch {
        return false;
      }
    },
  };
}

/*** Compose the canonical authorized runtime for one caller. */
function createComposer(
  input: CreateTrustedUwmHostInput,
  dataSources: Readonly<Record<string, DatabaseDataSourceConfig>>,
  handlers: UwmHostHandlers,
  access: ReturnType<typeof createAccess>,
) {
  return (definition: InternalRestApiDefinition, caller: undefined | UwmCaller, dryRun: boolean) =>
    composeAuthorizedApiRuntime({
      definition,
      context: { appId: input.appId, projectId: input.scope.projectId },
      authorizeAsync: ({ binding }) =>
        caller !== undefined && access.isGranted(caller, binding.operationId),
      database: {
        dataSources,
        resolveAdapter: () =>
          createUwmScopedDbAdapter(
            input.adapter,
            async (collection, record, intent) =>
              caller !== undefined &&
              (await access.isVisibleAsync(caller, collection, record, intent)),
            dryRun,
          ),
      },
      resolveHandler: createHandlerResolver(handlers, caller),
    });
}

/*** Read one referenced record only when the caller may see it. */
async function readVisibleAsync(
  input: CreateTrustedUwmHostInput,
  access: ReturnType<typeof createAccess>,
  caller: UwmCaller,
  target: Readonly<{
    collection: string;
    definition: DbCollectionDefinition | undefined;
    id: string;
  }>,
): Promise<null | UwmRecord> {
  const { collection, definition, id } = target;
  const result = await input.adapter.findById<UwmRecord>({
    table: collection,
    id,
    ...(definition?.schema === undefined ? {} : { schema: definition.schema }),
    ...(definition?.primaryKey === undefined ? {} : { idField: definition.primaryKey }),
  });
  const record = result.ok && 'data' in result ? result.data : null;
  if (record === null || !(await access.isVisibleAsync(caller, collection, record, 'read'))) {
    return null;
  }
  return record;
}

/*** Give the host operations the declared fields and the authorized invocation path. */
function createHostContext(
  isGranted: UwmHostContext['isGranted'],
  declared: ApiRuntime,
  dataSources: Readonly<Record<string, DatabaseDataSourceConfig>>,
  dispatchAsync: (caller: UwmCaller, request: ApiRequest, dryRun?: boolean) => Promise<ApiResponse>,
): UwmHostContext {
  const fieldsOf = (operationId: string) => {
    const target = declared.getBinding(operationId)?.operation.database;
    return target
      ? (dataSources[target.dataSourceId]?.collections?.[target.collection]?.fields ?? [])
      : [];
  };
  return {
    isGranted,
    hasOperation: (operationId) => declared.getBinding(operationId) !== undefined,
    fieldsOf,
    listOperationsWithField: (field) =>
      declared.bindings
        .filter(
          ({ operationId, operation }) =>
            operation.database?.operations.includes('select') === true &&
            fieldsOf(operationId).some(({ name }) => name === field),
        )
        .map(({ operationId }) => operationId),
    invokeAsync: (caller, request, options) => {
      const method = declared.getBinding(request.operationId)?.method ?? 'GET';
      return dispatchAsync(
        caller,
        { headers: {}, params: {}, query: {}, ...request, method },
        options?.dryRun,
      );
    },
  };
}

/*** Narrow the declaration to the one operation being executed. */
function restrict(
  definition: InternalRestApiDefinition,
  binding: ApiOperationBinding,
): InternalRestApiDefinition {
  const declaration = definition.handlers?.[binding.operationId];
  const { handlers: _handlers, ...rest } = definition;
  return {
    ...rest,
    endpoints: {
      [binding.endpoint.id]: {
        ...binding.endpoint,
        operations: { [binding.operation.id]: binding.operation },
      },
    },
    ...(declaration ? { handlers: { [binding.operationId]: declaration } } : {}),
  };
}

/*** Approve only host operations that match their published capability descriptor exactly. */
function createHandlerResolver(
  handlers: UwmHostHandlers,
  caller: undefined | UwmCaller,
): ComposeAuthorizedApiRuntimeOptions['resolveHandler'] {
  return ({ binding, declaration, context }) => {
    const capability = [
      ...UWM_CAPABILITIES,
      ...UWM_ENVIRONMENTAL_SOURCE_CAPABILITIES,
      ...UWM_RADAR_CAPABILITIES,
      ...UWM_SCIENCE_OPERATION_CAPABILITIES,
      ...UWM_SCIENTIFIC_METADATA_CAPABILITIES,
    ].find((item) => item.id === declaration.capability);
    if (capability?.id !== binding.operationId) return undefined;
    const handler: ApiHandler = async (request) => {
      const operation = handlers[binding.operationId];
      return operation && caller ? operation(request, caller) : uwmResponse(403, 'forbidden');
    };
    return {
      capability,
      approval: {
        operationId: binding.operationId,
        intent: binding.operation.intent,
        method: binding.method,
        capabilityId: capability.id,
        owner: capability.owner,
        scope: context,
      },
      handler,
    };
  };
}
