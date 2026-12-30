import type { TrustedExternalApiExecutionResult } from '@ankhorage/api';
import {
  createLindasZefixCompanyDiscoveryRequest,
  createLindasZefixOpenDataApi,
  type LindasZefixCompanyBinding,
  mapLindasZefixCompanyResult,
} from '@ankhorage/data-sources';
import { createRuntimeApiCapabilityExecutor } from '@ankhorage/runtime/api-capabilities';
import { isRecord } from '@ankhorage/utility/object';

import { createSingleRequestFetch } from './createSingleRequestFetch.js';
import type { TrustedZefixWorkerFetch } from './createTrustedZefixWorkerHandler.js';
import { readLindasZefixInput } from './readLindasZefixInput.js';
import type { TrustedLindasZefixOperation } from './zefixOperations.js';

/*** Execute one bounded public LINDAS request without resolving any credential. */
export async function executeLindasZefixOperationAsync(
  fetchImpl: TrustedZefixWorkerFetch,
  operation: TrustedLindasZefixOperation,
  input: unknown,
  signal: AbortSignal | undefined,
): Promise<TrustedExternalApiExecutionResult> {
  const discovery = readLindasZefixInput(operation, input);
  if (discovery === undefined) return unavailableResponse();
  try {
    const request = createLindasZefixCompanyDiscoveryRequest(discovery);
    const executor = createRuntimeApiCapabilityExecutor({
      apis: { 'lindas-zefix': createLindasZefixOpenDataApi() },
      fetch: createSingleRequestFetch(fetchImpl, signal),
    });
    const result = await executor({
      capability: 'api.lindas-zefix.company.discover',
      input: request.values,
    });
    if (!result.ok) return unavailableResponse();
    if (operation === 'lindas-zefix.company.discover') {
      return { status: 200, publicBody: result.data };
    }
    const companies = curateCompanies(result.data);
    return companies === undefined ? unavailableResponse() : { status: 200, publicBody: companies };
  } catch {
    return unavailableResponse();
  }
}

/***
 * Project SPARQL result rows into published company facts, dropping rows without a well-formed UID.
 * Returns undefined when the provider body is not a SPARQL result.
 */
function curateCompanies(value: unknown) {
  const results = isRecord(value) ? value.results : undefined;
  const bindings = isRecord(results) ? results.bindings : undefined;
  if (!Array.isArray(bindings) || !bindings.every(isCompanyBinding)) return undefined;
  return bindings.flatMap((binding) => {
    const mapped = mapLindasZefixCompanyResult(binding);
    return mapped === undefined ? [] : [mapped.company];
  });
}

/*** Narrow one unknown result row to SPARQL JSON value bindings. */
function isCompanyBinding(value: unknown): value is LindasZefixCompanyBinding {
  return (
    isRecord(value) &&
    Object.values(value).every((field) => isRecord(field) && typeof field.value === 'string')
  );
}

/*** Return the one caller-safe failure representation for public LINDAS execution failures. */
function unavailableResponse(): TrustedExternalApiExecutionResult {
  return { status: 502, publicBody: { error: { code: 'lindas_zefix_unavailable' } } };
}
