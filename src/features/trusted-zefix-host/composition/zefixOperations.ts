import {
  mapZefixCompanyResult,
  mapZefixLegalFormResult,
  type ZefixCompanyShort,
  type ZefixDFIEString,
  type ZefixLegalForm,
} from '@ankhorage/data-sources';
import type { createRuntimeApiCapabilityExecutor } from '@ankhorage/runtime/api-capabilities';
import { isRecord } from '@ankhorage/utility/object';

export type TrustedZefixOperation = 'company.get-by-uid' | 'company.search' | 'legal-form.list';

/** The credential-free LINDAS Zefix operations: geographic discovery, text search and UID search. */
export type TrustedLindasZefixOperation =
  | 'lindas-zefix.company.discover'
  | 'lindas-zefix.company.search-by-text'
  | 'lindas-zefix.company.search-by-uid';

/** An external operation admitted by the trusted Worker composition. */
export type TrustedWorkerExternalOperation = TrustedLindasZefixOperation | TrustedZefixOperation;

/*** Execute only an approved Zefix operation and return its matching curated projection. */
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
  const curated = curateZefixResult(operation, result.data);
  return curated === undefined ? zefixUnavailableResponse() : { body: curated };
}

/*** Strip provider wire payloads before any Zefix result crosses the trusted host boundary. */
function curateZefixResult(operation: TrustedZefixOperation, value: unknown) {
  if (!Array.isArray(value)) return undefined;
  return operation === 'legal-form.list' ? curateLegalForms(value) : curateCompanies(value);
}

/*** Project a company operation into only its documented company result. */
function curateCompanies(value: readonly unknown[]) {
  const mapped = value.map((candidate) => {
    const company = asZefixCompany(candidate);
    return company ? mapZefixCompanyResult(company) : undefined;
  });
  return mapped.every((result) => result !== undefined)
    ? mapped.map((result) => result.company)
    : undefined;
}

/*** Project a legal-form operation into only its documented legal-form result. */
function curateLegalForms(value: readonly unknown[]) {
  const mapped = value.map((candidate) => {
    const legalForm = asZefixLegalForm(candidate);
    return legalForm ? mapZefixLegalFormResult(legalForm) : undefined;
  });
  return mapped.every((result) => result !== undefined)
    ? mapped.map((result) => result.legalForm)
    : undefined;
}

/*** Return the one credential-safe failure representation for Vault or provider failures. */
function zefixUnavailableResponse() {
  return { status: 502, body: { error: { code: 'zefix_unavailable' } } };
}

/*** Narrow unknown endpoint data to the optional-field Zefix short-company DTO. */
function asZefixCompany(value: unknown): undefined | ZefixCompanyShort {
  return isRecord(value) &&
    optionalString(value.name) &&
    optionalString(value.uid) &&
    optionalString(value.chid) &&
    optionalString(value.legalSeat)
    ? value
    : undefined;
}

/*** Narrow Zefix legal-form wire data before it can be mapped across the trusted boundary. */
function asZefixLegalForm(value: unknown): undefined | ZefixLegalForm {
  if (!isRecord(value) || !optionalNumber(value.id) || !optionalString(value.uid)) return undefined;
  const name = asZefixTranslation(value.name);
  const shortName = asZefixTranslation(value.shortName);
  if (
    (value.name !== undefined && name === undefined) ||
    (value.shortName !== undefined && shortName === undefined)
  )
    return undefined;
  return {
    ...(typeof value.id === 'number' ? { id: value.id } : {}),
    ...(typeof value.uid === 'string' ? { uid: value.uid } : {}),
    ...(name === undefined ? {} : { name }),
    ...(shortName === undefined ? {} : { shortName }),
  };
}

/*** Accept missing or string wire fields while rejecting non-serializable provider data. */
function optionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string';
}

/*** Accept a missing or numeric provider identifier while rejecting malformed legal-form records. */
function optionalNumber(value: unknown): boolean {
  return value === undefined || typeof value === 'number';
}

/*** Copy only documented localized labels from a legal-form provider record. */
function asZefixTranslation(value: unknown): undefined | ZefixDFIEString {
  if (value === undefined) return undefined;
  if (
    !isRecord(value) ||
    !Object.entries(value).every(
      ([language, label]) =>
        (language === 'de' || language === 'en' || language === 'fr' || language === 'it') &&
        typeof label === 'string',
    )
  )
    return undefined;
  return {
    ...(typeof value.de === 'string' ? { de: value.de } : {}),
    ...(typeof value.en === 'string' ? { en: value.en } : {}),
    ...(typeof value.fr === 'string' ? { fr: value.fr } : {}),
    ...(typeof value.it === 'string' ? { it: value.it } : {}),
  };
}

type HostBindingValue =
  boolean | HostBindingRecord | null | number | readonly HostBindingValue[] | string;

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
