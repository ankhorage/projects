import type { ApiRequest, TrustedExternalApiExecutionResult } from '@ankhorage/api';
import { isRecord } from '@ankhorage/utility/object';

import type { WorkerDatabaseOperation } from './createWorkerDatabaseOperations.js';

const INPUT_KEYS = ['body', 'params', 'query'] as const;

/*** Dispatch one admitted database operation through its authorized API runtime. */
export async function executeWorkerDatabaseOperationAsync(
  operation: WorkerDatabaseOperation,
  input: unknown,
): Promise<TrustedExternalApiExecutionResult> {
  const request = toApiRequest(operation, input);
  if (request === undefined) return invalidInput();
  const response = await operation.runtime.dispatchAsync(request);
  return { status: response.status, publicBody: response.body };
}

/*** Map the bounded Worker input onto the API request without accepting any other request part. */
function toApiRequest(operation: WorkerDatabaseOperation, input: unknown): ApiRequest | undefined {
  const values = input === undefined ? {} : input;
  if (!isRecord(values) || !Object.keys(values).every(isInputKey)) return undefined;
  const params = values.params === undefined ? {} : values.params;
  const query = values.query === undefined ? {} : values.query;
  if (!isStringMap(params) || !isQueryMap(query)) return undefined;
  return {
    method: operation.binding.method,
    operationId: operation.binding.operationId,
    headers: {},
    params,
    query,
    ...(values.body === undefined ? {} : { body: values.body }),
  };
}

/*** Recognize the only caller-controlled request parts of a database operation. */
function isInputKey(key: string): boolean {
  return INPUT_KEYS.some((candidate) => candidate === key);
}

/*** Narrow route parameters to string values. */
function isStringMap(value: unknown): value is Readonly<Record<string, string>> {
  return isRecord(value) && Object.values(value).every((entry) => typeof entry === 'string');
}

/*** Narrow query parameters to string or string-list values. */
function isQueryMap(value: unknown): value is Readonly<Record<string, readonly string[] | string>> {
  return (
    isRecord(value) &&
    Object.values(value).every(
      (entry) =>
        typeof entry === 'string' ||
        (Array.isArray(entry) && entry.every((item) => typeof item === 'string')),
    )
  );
}

/*** Return the one caller-safe response for malformed database operation input. */
function invalidInput(): TrustedExternalApiExecutionResult {
  return { status: 400, publicBody: { error: { code: 'invalid_input' } } };
}
