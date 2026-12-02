/*** Render serializable data as deterministic, policy-compliant TypeScript source. */
export function formatTypeScriptLiteral(value: unknown, depth = 0): string {
  if (value === null) return 'null';
  if (typeof value === 'string') return formatTypeScriptString(value);
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return formatTypeScriptArray(value, depth);
  if (isRecord(value)) return formatTypeScriptRecord(value, depth);
  throw new Error('Generated manifest values must be JSON-serializable.');
}

/*** Render a serializable array with canonical indentation and trailing commas. */
function formatTypeScriptArray(values: readonly unknown[], depth: number): string {
  if (values.length === 0) return '[]';
  const indentation = '  '.repeat(depth + 1);
  const closingIndentation = '  '.repeat(depth);
  return `[\n${values.map((value) => `${indentation}${formatTypeScriptLiteral(value, depth + 1)},`).join('\n')}\n${closingIndentation}]`;
}

/*** Render an object with sorted keys so equal manifests produce equal source. */
function formatTypeScriptRecord(value: Readonly<Record<string, unknown>>, depth: number): string {
  const entries = Object.entries(value)
    .filter(([, entryValue]) => entryValue !== undefined)
    .sort(([left], [right]) => left.localeCompare(right));
  if (entries.length === 0) return '{}';
  const indentation = '  '.repeat(depth + 1);
  const closingIndentation = '  '.repeat(depth);
  return `{\n${entries.map(([key, entryValue]) => `${indentation}${formatTypeScriptPropertyKey(key)}: ${formatTypeScriptLiteral(entryValue, depth + 1)},`).join('\n')}\n${closingIndentation}}`;
}

/*** Use an identifier key where TypeScript permits it and quote required property names. */
function formatTypeScriptPropertyKey(key: string): string {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/u.test(key) ? key : formatTypeScriptString(key);
}

/*** Emit a single-quoted TypeScript string without a formatter runtime dependency. */
function formatTypeScriptString(value: string): string {
  const jsonContent = JSON.stringify(value).slice(1, -1);
  return `'${jsonContent.replaceAll("'", "\\'").replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029')}'`;
}

/*** Narrow a JSON-compatible object for recursive rendering. */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
