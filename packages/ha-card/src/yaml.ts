/**
 * Minimal YAML writer for card configs (plain objects, arrays, strings, numbers, booleans).
 *
 * Home Assistant reads YAML 1.1, where `yes`, `no`, `on`, `off` are booleans, so any string that
 * is not obviously a plain identifier, path or entity id is single-quoted. Key order is kept.
 */

/** Plain scalars that are safe in YAML 1.1 and 1.2: letters, digits, `_ . / -`, not starting with `-` or `.`. */
const PLAIN = /^[A-Za-z_/][A-Za-z0-9_./-]*$/;
/** Words YAML 1.1 or 1.2 would read as something other than a string. */
const RESERVED = /^(y|n|yes|no|on|off|true|false|null|~)$/i;

/** C0/C1 controls, DEL, line and paragraph separators, BOM, and the non-characters U+FFFE/FFFF. */
// eslint-disable-next-line no-control-regex
const NON_PRINTABLE_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\ufeff\ufffe\uffff]/g;
/** A surrogate without its pair: not a character, so YAML cannot hold it even escaped. */
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
const ESCAPES: Record<string, string> = { '\n': '\\n', '\t': '\\t', '\r': '\\r' };

function doubleQuoted(value: string): string {
  const body = value
    .replace(/[\\"]/g, (c) => `\\${c}`)
    .replace(
      NON_PRINTABLE_CHARS,
      (c) => ESCAPES[c] ?? `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
    );
  return `"${body}"`;
}

export function yamlScalar(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`Cannot write ${value} to YAML`);
    return String(value);
  }
  if (typeof value === 'string') {
    const text = value.replace(LONE_SURROGATE, '\ufffd');
    if (PLAIN.test(text) && !RESERVED.test(text)) return text;
    // Line breaks and control characters only survive in a double-quoted scalar with escapes.
    // (`search` ignores the g flag's lastIndex, unlike `test`.)
    if (text.search(NON_PRINTABLE_CHARS) >= 0) return doubleQuoted(text);
    return `'${text.replace(/'/g, "''")}'`;
  }
  throw new Error(`Cannot write a ${typeof value} as a YAML scalar`);
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function writeKey(key: string): string {
  return PLAIN.test(key) && !RESERVED.test(key) ? key : yamlScalar(key);
}

function writeObject(obj: Record<string, unknown>, indent: string, out: string[], first?: string) {
  let lead = first;
  const entries = Object.entries(obj).filter(([, v]) => v !== undefined);
  if (entries.length === 0) {
    out.push(`${lead ?? indent}{}`);
    return;
  }
  for (const [k, v] of entries) {
    const prefix = `${lead ?? indent}${writeKey(k)}:`;
    lead = undefined;
    writeValue(v, indent, prefix, out);
  }
}

function writeValue(v: unknown, indent: string, prefix: string, out: string[]) {
  if (isPlainObject(v)) {
    if (Object.values(v).every((x) => x === undefined)) {
      out.push(`${prefix} {}`);
      return;
    }
    out.push(prefix);
    writeObject(v, indent + '  ', out);
  } else if (Array.isArray(v)) {
    if (v.length === 0) {
      out.push(`${prefix} []`);
      return;
    }
    out.push(prefix);
    writeArray(v, indent + '  ', out);
  } else {
    out.push(`${prefix} ${yamlScalar(v)}`);
  }
}

function writeArray(arr: readonly unknown[], indent: string, out: string[]) {
  for (const item of arr) {
    if (isPlainObject(item)) {
      writeObject(item, indent + '  ', out, `${indent}- `);
    } else if (Array.isArray(item)) {
      throw new Error('Nested arrays are not supported');
    } else {
      out.push(`${indent}- ${yamlScalar(item)}`);
    }
  }
}

/** Block-style YAML for a card config (a plain object). Ends with a newline. */
export function toYaml(config: object): string {
  if (!isPlainObject(config)) throw new Error('toYaml expects a plain object');
  const out: string[] = [];
  writeObject(config, '', out);
  return out.join('\n') + '\n';
}
