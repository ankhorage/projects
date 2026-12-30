import type { LindasZefixCompanyDiscoveryInput } from '@ankhorage/data-sources';

import { isHostBindingRecord, type TrustedLindasZefixOperation } from './zefixOperations.js';

/*** Accept only the exact input shape of one LINDAS operation before creating its SPARQL query. */
export function readLindasZefixInput(
  operation: TrustedLindasZefixOperation,
  input: unknown,
): LindasZefixCompanyDiscoveryInput | undefined {
  if (!isHostBindingRecord(input) || !hasOperationShape(operation, Object.keys(input))) {
    return undefined;
  }
  const { limit, ...filters } = input;
  if (typeof limit !== 'number' || limit > MAX_LIMIT) return undefined;
  const { cantonId, municipalityId, offset, text, uid } = filters;
  if (![cantonId, municipalityId, offset].every(isOptionalNumber)) return undefined;
  if (![text, uid].every(isOptionalString)) return undefined;
  return {
    limit,
    ...(typeof cantonId === 'number' ? { cantonId } : {}),
    ...(typeof municipalityId === 'number' ? { municipalityId } : {}),
    ...(typeof offset === 'number' ? { offset } : {}),
    ...(typeof text === 'string' ? { text } : {}),
    ...(typeof uid === 'string' ? { uid } : {}),
  };
}

/** The largest fixed-shape LINDAS page a caller may request through this host. */
const MAX_LIMIT = 100;

/*** Reject missing required fields and any field the operation does not admit. */
function hasOperationShape(
  operation: TrustedLindasZefixOperation,
  keys: readonly string[],
): boolean {
  const { required, optional } = resolveInputShape(operation);
  return (
    required.every((key) => keys.includes(key)) &&
    keys.every((key) => required.includes(key) || optional.includes(key))
  );
}

/*** Name the required and optional input fields of each LINDAS operation. */
function resolveInputShape(
  operation: TrustedLindasZefixOperation,
): Readonly<{ optional: readonly string[]; required: readonly string[] }> {
  switch (operation) {
    case 'lindas-zefix.company.discover':
      return { required: ['cantonId', 'limit'], optional: ['municipalityId', 'offset'] };
    case 'lindas-zefix.company.search-by-text':
      return { required: ['limit', 'text'], optional: ['cantonId', 'municipalityId', 'offset'] };
    case 'lindas-zefix.company.search-by-uid':
      return { required: ['limit', 'uid'], optional: ['offset'] };
  }
}

/*** Accept a missing or numeric input field. */
function isOptionalNumber(value: unknown): boolean {
  return value === undefined || typeof value === 'number';
}

/*** Accept a missing or string input field. */
function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string';
}
