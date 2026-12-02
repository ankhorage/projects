import { mapZefixCompanyResult, type ZefixCompanyShort } from '@ankhorage/data-sources';
import type { createRuntimeApiCapabilityExecutor } from '@ankhorage/runtime/api-capabilities';
import { isRecord } from '@ankhorage/utility/object';

export type TrustedZefixOperation = 'company.search' | 'company.get-by-uid';

/*** Execute only an approved Zefix operation and return the curated company projection. */
export async function executeZefixOperationAsync(
  executor: ReturnType<typeof createRuntimeApiCapabilityExecutor>,
  operation: TrustedZefixOperation,
  input: unknown,
) {
  const values = isHostBindingRecord(input) ? input : undefined;
  const result = await executor({
    capability: `api.zefix.${operation}`,
    ...(values === undefined ? {} : { input: values }),
  });
  if (!result.ok) return zefixUnavailableResponse();
  const companies = curateZefixResult(result.data);
  return companies === undefined ? zefixUnavailableResponse() : { body: companies };
}

/*** Strip provider wire payloads before any Zefix result crosses the trusted host boundary. */
function curateZefixResult(value: unknown) {
  if (!Array.isArray(value)) return undefined;
  const mapped = value.map((candidate) => {
    const company = asZefixCompany(candidate);
    return company ? mapZefixCompanyResult(company) : undefined;
  });
  return mapped.every((result) => result !== undefined)
    ? mapped.map((result) => result.company)
    : undefined;
}

/*** Return the one credential-safe failure representation for Vault or provider failures. */
function zefixUnavailableResponse() {
  return { status: 502, body: { error: { code: 'zefix_unavailable' } } };
}

/*** Narrow unknown endpoint data to the optional-field Zefix short-company DTO. */
function asZefixCompany(value: unknown): ZefixCompanyShort | undefined {
  return isRecord(value) &&
    optionalString(value.name) &&
    optionalString(value.uid) &&
    optionalString(value.chid) &&
    optionalString(value.legalSeat)
    ? value
    : undefined;
}

/*** Accept missing or string wire fields while rejecting non-serializable provider data. */
function optionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string';
}

type HostBindingValue =
  string | number | boolean | null | readonly HostBindingValue[] | HostBindingRecord;

interface HostBindingRecord {
  readonly [key: string]: HostBindingValue;
}

/*** Admit only serializable operation input before passing it to Runtime's binding executor. */
export function isHostBindingRecord(value: unknown): value is HostBindingRecord {
  return isRecord(value) && Object.values(value).every(isHostBindingValue);
}

/*** Recursively reject host objects and functions from untrusted request input. */
function isHostBindingValue(value: unknown): value is HostBindingValue {
  return (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    (Array.isArray(value) && value.every(isHostBindingValue)) ||
    (isRecord(value) && Object.values(value).every(isHostBindingValue))
  );
}
