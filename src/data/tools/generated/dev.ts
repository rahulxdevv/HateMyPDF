import type { Field, Tool } from '../../../lib/tools/types';

type Values = Record<string, string | number | boolean>;
type Result = { text: string; label?: string; note?: string };
type DevOp = { slug: string; name: string; desc: string; fields: Field[]; run: (values: Values) => Result | string };

const s = (value: unknown, fallback = ''): string => value === undefined || value === null ? fallback : String(value);
const n = (value: unknown, fallback = 0): number => { const parsed = Number.parseFloat(String(value ?? '')); return Number.isFinite(parsed) ? parsed : fallback; };
const area = (id: string, label: string, value = ''): Field => ({ id, label, type: 'textarea', value, rows: 8, required: true, mono: true });
const textField = (id: string, label: string, value = '', extra: Partial<Field> = {}): Field => ({ id, label, type: 'text', value, ...extra });
const numField = (id: string, label: string, value: number, extra: Partial<Field> = {}): Field => ({ id, label, type: 'number', value, ...extra });
const selectField = (id: string, label: string, value: string, options: { value: string; label: string }[], extra: Partial<Field> = {}): Field => ({ id, label, type: 'select', value, options, ...extra });
const boolField = (id: string, label: string, value = false): Field => ({ id, label, type: 'checkbox', value });

function parseJson(input: string): unknown {
  try { return JSON.parse(input); } catch { throw new Error('That is not valid JSON. Check commas, quotes and brackets.'); }
}
const jsonText = (input: string): string => JSON.stringify(parseJson(input), null, 2);
const cap = (name: string): string => name.replace(/[^a-zA-Z0-9]+(.)?/g, (_, char) => char ? char.toUpperCase() : '').replace(/^./, (char) => char.toUpperCase());
const snake = (name: string): string => name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[^a-zA-Z0-9]+/g, '_').toLowerCase();
const quote = (value: string): string => JSON.stringify(value);

function typeOf(value: unknown, name: string, mode: 'ts' | 'go' | 'python' | 'php'): string {
  if (value === null) return mode === 'ts' ? 'null' : mode === 'python' ? 'None' : 'any';
  if (Array.isArray(value)) {
    const inner = value.length ? typeOf(value[0], name + 'Item', mode) : 'any';
    return mode === 'ts' ? inner + '[]' : mode === 'go' ? '[]' + inner : mode === 'python' ? 'list[' + inner + ']' : 'array';
  }
  if (typeof value === 'object') return cap(name);
  if (typeof value === 'string') return mode === 'ts' ? 'string' : mode === 'go' ? 'string' : mode === 'python' ? 'str' : 'string';
  if (typeof value === 'number') return mode === 'ts' ? 'number' : mode === 'go' ? 'float64' : mode === 'python' ? 'float' : 'float';
  return mode === 'ts' ? 'boolean' : mode === 'go' ? 'bool' : mode === 'python' ? 'bool' : 'bool';
}

function typescriptInterface(value: unknown, name = 'Root'): string {
  if (typeof value !== 'object' || value === null) return 'type ' + name + ' = ' + typeOf(value, name, 'ts') + ';';
  const lines: string[] = [];
  const nested: string[] = [];
  if (Array.isArray(value)) return 'type ' + name + ' = ' + typeOf(value, name, 'ts') + ';';
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (child && typeof child === 'object' && !Array.isArray(child)) nested.push(typescriptInterface(child, cap(key)));
    else if (Array.isArray(child) && child[0] && typeof child[0] === 'object') nested.push(typescriptInterface(child[0], cap(key) + 'Item'));
    lines.push('  ' + (key.match(/^[A-Za-z_$][\w$]*$/) ? key : JSON.stringify(key)) + ': ' + typeOf(child, cap(key), 'ts') + ';');
  }
  return nested.concat('export interface ' + name + ' {\n' + lines.join('\n') + '\n}').join('\n\n');
}

function goStruct(value: unknown, name = 'Root'): string {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return 'type ' + name + ' ' + typeOf(value, name, 'go');
  const lines: string[] = [];
  const nested: string[] = [];
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (child && typeof child === 'object' && !Array.isArray(child)) nested.push(goStruct(child, cap(key)));
    if (Array.isArray(child) && child[0] && typeof child[0] === 'object') nested.push(goStruct(child[0], cap(key) + 'Item'));
    lines.push('\t' + cap(key) + ' ' + typeOf(child, cap(key), 'go') + ' `json:"' + key + '"`');
  }
  return nested.concat('type ' + name + ' struct {\n' + lines.join('\n') + '\n}').join('\n\n');
}

function pythonDataclass(value: unknown, name = 'Root'): string {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return '# ' + name + ': ' + typeOf(value, name, 'python');
  const lines: string[] = [];
  const nested: string[] = [];
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (child && typeof child === 'object' && !Array.isArray(child)) nested.push(pythonDataclass(child, cap(key)));
    if (Array.isArray(child) && child[0] && typeof child[0] === 'object') nested.push(pythonDataclass(child[0], cap(key) + 'Item'));
    lines.push('    ' + snake(key) + ': ' + typeOf(child, cap(key), 'python'));
  }
  return nested.concat('@dataclass\nclass ' + name + ':\n' + (lines.length ? lines.join('\n') : '    pass')).join('\n\n');
}

function phpArray(value: unknown, indent = 0): string {
  const pad = '  '.repeat(indent);
  if (Array.isArray(value)) return '[\n' + value.map((item) => pad + '  ' + phpArray(item, indent + 1) + ',').join('\n') + '\n' + pad + ']';
  if (value && typeof value === 'object') return '[\n' + Object.entries(value as Record<string, unknown>).map(([key, child]) => pad + '  ' + quote(key) + ' => ' + phpArray(child, indent + 1) + ',').join('\n') + '\n' + pad + ']';
  return typeof value === 'string' ? quote(value) : String(value);
}

function flatten(value: unknown, prefix = '', output: Record<string, unknown> = {}): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) flatten(child, prefix ? prefix + '.' + key : key, output);
  } else output[prefix] = value;
  return output;
}

function unflatten(flat: Record<string, unknown>): unknown {
  const root: Record<string, unknown> = {};
  for (const [path, value] of Object.entries(flat)) {
    const parts = path.split('.');
    let cursor: Record<string, unknown> = root;
    parts.forEach((part, index) => {
      if (index === parts.length - 1) cursor[part] = value;
      else cursor = (cursor[part] ||= {}) as Record<string, unknown>;
    });
  }
  return root;
}

function inferSchema(value: unknown): Record<string, unknown> {
  if (value === null) return { type: 'null' };
  if (Array.isArray(value)) return { type: 'array', items: value.length ? inferSchema(value[0]) : {} };
  if (typeof value === 'object') return { type: 'object', properties: Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, child]) => [key, inferSchema(child)])), required: Object.keys(value as Record<string, unknown>) };
  return { type: typeof value === 'number' ? (Number.isInteger(value) ? 'integer' : 'number') : typeof value };
}

function toYaml(value: unknown, indent = 0): string {
  const pad = '  '.repeat(indent);
  if (Array.isArray(value)) return value.map((item) => {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const body = toYaml(item, indent + 1).split('\n');
      return pad + '- ' + body[0].trimStart() + (body.length > 1 ? '\n' + body.slice(1).join('\n') : '');
    }
    return pad + '- ' + (item && typeof item === 'object' ? '\n' + toYaml(item, indent + 1) : String(item));
  }).join('\n');
  if (value && typeof value === 'object') return Object.entries(value as Record<string, unknown>).map(([key, child]) => {
    const scalar = child === null || typeof child !== 'object';
    return pad + key + ':' + (scalar ? ' ' + (typeof child === 'string' ? quote(child) : String(child)) : '\n' + toYaml(child, indent + 1));
  }).join('\n');
  return pad + String(value);
}

function scalar(input: string): unknown {
  const value = input.trim();
  if (!value || value === 'null' || value === '~') return null;
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (/^-?\d+(?:\.\d+)?$/.test(value)) return Number(value);
  if (/^["'].*["']$/.test(value)) return value.slice(1, -1);
  return value;
}

function parseYaml(input: string): unknown {
  const rows = input.replace(/\r\n?/g, '\n').split('\n').filter((line) => line.trim() && !line.trim().startsWith('#'));
  let index = 0;
  const block = (indent: number): unknown => {
    if (index >= rows.length) return null;
    const isArray = rows[index].match(/^( *)- /);
    if (isArray && isArray[1].length === indent) {
      const result: unknown[] = [];
      while (index < rows.length) {
        const line = rows[index];
        const match = line.match(/^( *)- ?(.*)$/);
        if (!match || match[1].length !== indent) break;
        index += 1;
        const rest = match[2];
        if (!rest) result.push(block(indent + 2));
        else if (rest.includes(': ')) {
          const item: Record<string, unknown> = {};
          const cut = rest.indexOf(': ');
          item[rest.slice(0, cut)] = scalar(rest.slice(cut + 2));
          while (index < rows.length) {
            const next = rows[index].match(/^( *)([^:]+): ?(.*)$/);
            if (!next || next[1].length <= indent) break;
            index += 1;
            item[next[2].trim()] = next[3] ? scalar(next[3]) : block(next[1].length + 2);
          }
          result.push(item);
        } else result.push(scalar(rest));
      }
      return result;
    }
    const result: Record<string, unknown> = {};
    while (index < rows.length) {
      const line = rows[index];
      const match = line.match(/^( *)([^:]+): ?(.*)$/);
      if (!match || match[1].length !== indent) break;
      index += 1;
      result[match[2].trim()] = match[3] ? scalar(match[3]) : block(indent + 2);
    }
    return result;
  };
  return block(0);
}

function rgbToHex(red: number, green: number, blue: number): string {
  return '#' + [red, green, blue].map((value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0')).join('');
}
function hslToRgb(hue: number, saturation: number, lightness: number): [number, number, number] {
  const h = ((hue % 360) + 360) % 360 / 360;
  const sValue = Math.max(0, Math.min(100, saturation)) / 100;
  const lValue = Math.max(0, Math.min(100, lightness)) / 100;
  if (!sValue) { const value = Math.round(lValue * 255); return [value, value, value]; }
  const q = lValue < 0.5 ? lValue * (1 + sValue) : lValue + sValue - lValue * sValue;
  const p = 2 * lValue - q;
  const channel = (t: number): number => { let value = t; if (value < 0) value += 1; if (value > 1) value -= 1; if (value < 1 / 6) return p + (q - p) * 6 * value; if (value < 1 / 2) return q; if (value < 2 / 3) return p + (q - p) * (2 / 3 - value) * 6; return p; };
  return [Math.round(channel(h + 1 / 3) * 255), Math.round(channel(h) * 255), Math.round(channel(h - 1 / 3) * 255)];
}
function rgbToHsl(red: number, green: number, blue: number): [number, number, number] {
  const r = red / 255, g = green / 255, b = blue / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const lightness = (max + min) / 2;
  if (max === min) return [0, 0, Math.round(lightness * 100)];
  const delta = max - min;
  const saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let hue = max === r ? (g - b) / delta + (g < b ? 6 : 0) : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  hue *= 60;
  return [Math.round(hue), Math.round(saturation * 100), Math.round(lightness * 100)];
}
function parseHex(value: string): [number, number, number] {
  const hex = value.replace('#', '').trim();
  if (!/^[0-9a-f]{3}$|^[0-9a-f]{6}$/i.test(hex)) throw new Error('Enter a hex colour such as #22c55e.');
  const full = hex.length === 3 ? hex.split('').map((char) => char + char).join('') : hex;
  return [Number.parseInt(full.slice(0, 2), 16), Number.parseInt(full.slice(2, 4), 16), Number.parseInt(full.slice(4, 6), 16)];
}
function relativeLuminance(red: number, green: number, blue: number): number {
  const channels = [red, green, blue].map((value) => { const channel = value / 255; return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}
function contrastRatio(first: string, second: string): number {
  const a = relativeLuminance(...parseHex(first));
  const b = relativeLuminance(...parseHex(second));
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const ops: DevOp[] = [
  { slug: 'json-to-go-struct', name: 'JSON to Go Struct', desc: 'Generate a Go struct with json tags from a sample JSON object.', fields: [area('input', 'JSON', '{\n  "name": "Ada",\n  "age": 36\n}')], run: (values) => goStruct(parseJson(s(values.input))) },
  { slug: 'json-to-typescript-interface', name: 'JSON to TypeScript Interface', desc: 'Turn a JSON sample into TypeScript interfaces, including nested objects and arrays.', fields: [area('input', 'JSON', '{\n  "name": "Ada",\n  "tags": ["math"]\n}')], run: (values) => typescriptInterface(parseJson(s(values.input))) },
  { slug: 'json-to-python-dataclass', name: 'JSON to Python Dataclass', desc: 'Generate typed Python dataclasses from a JSON object.', fields: [area('input', 'JSON', '{\n  "name": "Ada",\n  "age": 36\n}')], run: (values) => 'from dataclasses import dataclass\n\n' + pythonDataclass(parseJson(s(values.input))) },
  { slug: 'json-to-php-array', name: 'JSON to PHP Array', desc: 'Convert JSON into a formatted PHP associative array.', fields: [area('input', 'JSON', '{\n  "name": "Ada",\n  "age": 36\n}')], run: (values) => '$data = ' + phpArray(parseJson(s(values.input))) + ';' },
  { slug: 'json-to-query-string', name: 'JSON to Query String', desc: 'Flatten a JSON object into URL query parameters, including nested keys.', fields: [area('input', 'JSON', '{\n  "search": "pdf",\n  "page": 2\n}')], run: (values) => { const flat = flatten(parseJson(s(values.input))); return Object.entries(flat).map(([key, value]) => encodeURIComponent(key) + '=' + encodeURIComponent(String(value))).join('&'); } },
  { slug: 'query-string-to-json', name: 'Query String to JSON', desc: 'Parse URL query parameters into a readable JSON object.', fields: [area('input', 'Query string', 'search=pdf&page=2')], run: (values) => JSON.stringify(Object.fromEntries(new URLSearchParams(s(values.input)).entries()), null, 2) },
  { slug: 'json-to-env', name: 'JSON to .env', desc: 'Turn a flat JSON object into dotenv KEY=value lines.', fields: [area('input', 'JSON', '{\n  "API_URL": "https://example.com",\n  "DEBUG": false\n}')], run: (values) => { const flat = flatten(parseJson(s(values.input))); return Object.entries(flat).map(([key, value]) => key.replace(/[^A-Za-z0-9_]/g, '_').toUpperCase() + '=' + String(value)).join('\n'); } },
  { slug: 'json-to-properties', name: 'JSON to Properties', desc: 'Flatten JSON into Java-style properties with dotted keys.', fields: [area('input', 'JSON', '{\n  "app": { "name": "HateMyPDF" }\n}')], run: (values) => { const flat = flatten(parseJson(s(values.input))); return Object.entries(flat).map(([key, value]) => key + '=' + String(value)).join('\n'); } },
  { slug: 'json-flatten', name: 'Flatten JSON', desc: 'Flatten nested JSON into dotted keys for spreadsheets and environment files.', fields: [area('input', 'JSON', '{\n  "user": { "name": "Ada" }\n}')], run: (values) => JSON.stringify(flatten(parseJson(s(values.input))), null, 2) },
  { slug: 'json-unflatten', name: 'Unflatten JSON', desc: 'Turn dotted keys back into nested JSON objects.', fields: [area('input', 'Flat JSON', '{\n  "user.name": "Ada"\n}')], run: (values) => JSON.stringify(unflatten(parseJson(s(values.input)) as Record<string, unknown>), null, 2) },
  { slug: 'json-schema-generator', name: 'JSON Schema Generator', desc: 'Infer a JSON Schema draft object from a sample payload.', fields: [area('input', 'JSON', '{\n  "name": "Ada",\n  "age": 36\n}')], run: (values) => JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', ...inferSchema(parseJson(s(values.input))) }, null, 2) },
  { slug: 'json-to-markdown-table', name: 'JSON to Markdown Table', desc: 'Render an array of JSON objects as a Markdown table.', fields: [area('input', 'JSON array', '[\n  { "name": "Ada", "age": 36 },\n  { "name": "Linus", "age": 54 }\n]')], run: (values) => { const data = parseJson(s(values.input)); if (!Array.isArray(data) || !data.every((row) => row && typeof row === 'object')) throw new Error('Use an array of objects.'); const rows = data as Record<string, unknown>[]; const columns = Array.from(new Set(rows.flatMap((row) => Object.keys(row)))); return ['| ' + columns.join(' | ') + ' |', '| ' + columns.map(() => '---').join(' | ') + ' |', ...rows.map((row) => '| ' + columns.map((column) => String(row[column] ?? '').replace(/\|/g, '\\|')).join(' | ') + ' |')].join('\n'); } },
  { slug: 'json-key-renamer', name: 'JSON Key Renamer', desc: 'Rename matching JSON keys throughout a document without touching values.', fields: [area('input', 'JSON', '{\n  "old_name": 1\n}'), textField('find', 'Find key', 'old_name'), textField('replace', 'New key', 'new_name')], run: (values) => { const find = s(values.find); const replacement = s(values.replace); const walk = (value: unknown): unknown => Array.isArray(value) ? value.map(walk) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, child]) => [key === find ? replacement : key, walk(child)])) : value; return JSON.stringify(walk(parseJson(s(values.input))), null, 2); } },
  { slug: 'json-merge', name: 'Merge JSON Objects', desc: 'Combine two JSON objects, with values from the second object taking priority.', fields: [area('input', 'First JSON', '{\n  "a": 1\n}'), area('second', 'Second JSON', '{\n  "b": 2\n}')], run: (values) => { const first = parseJson(s(values.input)); const second = parseJson(s(values.second)); if (Array.isArray(first) || Array.isArray(second)) throw new Error('Use JSON objects, not arrays.'); return JSON.stringify({ ...(first as Record<string, unknown>), ...(second as Record<string, unknown>) }, null, 2); } },
  { slug: 'json-path-extractor', name: 'JSON Path Extractor', desc: 'Read a nested value using a dot path such as user.name or items.0.id.', fields: [area('input', 'JSON', '{\n  "user": { "name": "Ada" }\n}'), textField('path', 'Path', 'user.name')], run: (values) => { let cursor: unknown = parseJson(s(values.input)); for (const part of s(values.path).replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean)) { if (cursor === null || typeof cursor !== 'object') return 'Path not found.'; cursor = (cursor as Record<string, unknown>)[part]; } return typeof cursor === 'string' ? cursor : JSON.stringify(cursor, null, 2); } },
  { slug: 'json-to-yaml', name: 'JSON to YAML', desc: 'Convert JSON into readable, indented YAML with quoted strings where needed.', fields: [area('input', 'JSON', '{\n  "name": "Ada",\n  "tags": ["math", "code"]\n}')], run: (values) => toYaml(parseJson(s(values.input))) },
  { slug: 'yaml-to-json', name: 'YAML to JSON', desc: 'Parse simple YAML mappings and lists into formatted JSON.', fields: [area('input', 'YAML', 'name: Ada\ntags:\n  - math\n  - code')], run: (values) => JSON.stringify(parseYaml(s(values.input)), null, 2) },
  { slug: 'json-to-jsonl', name: 'JSON to JSON Lines', desc: 'Turn a JSON array into one compact JSON object per line.', fields: [area('input', 'JSON array', '[\n  { "id": 1 },\n  { "id": 2 }\n]')], run: (values) => { const data = parseJson(s(values.input)); if (!Array.isArray(data)) throw new Error('Use a JSON array.'); return data.map((row) => JSON.stringify(row)).join('\n'); } },
  { slug: 'jsonl-to-json', name: 'JSON Lines to JSON', desc: 'Combine one JSON object per line into a formatted JSON array.', fields: [area('input', 'JSON Lines', '{"id":1}\n{"id":2}')], run: (values) => JSON.stringify(s(values.input).split(/\r?\n/).filter((line) => line.trim()).map((line) => parseJson(line)), null, 2) },
  { slug: 'json-to-sql-insert', name: 'JSON to SQL Insert', desc: 'Generate parameter-safe SQL INSERT statements from JSON objects.', fields: [area('input', 'JSON', '[\n  { "name": "Ada", "age": 36 }\n]'), textField('table', 'Table name', 'people')], run: (values) => { const data = parseJson(s(values.input)); const rows = Array.isArray(data) ? data : [data]; if (!rows.every((row) => row && typeof row === 'object')) throw new Error('Use objects or an array of objects.'); const table = s(values.table, 'data').replace(/[^A-Za-z0-9_]/g, ''); return rows.map((row) => { const entries = Object.entries(row as Record<string, unknown>); return 'INSERT INTO ' + table + ' (' + entries.map(([key]) => key).join(', ') + ') VALUES (' + entries.map(([, value]) => value === null ? 'NULL' : typeof value === 'number' ? String(value) : "'" + String(value).replace(/'/g, "''") + "'").join(', ') + ');'; }).join('\n'); } },

  { slug: 'base64-encode', name: 'Base64 Encoder', desc: 'Encode UTF-8 text as standard Base64 for tokens, headers and data URIs.', fields: [area('input', 'Text to encode', 'HateMyPDF')], run: (values) => btoa(String.fromCharCode(...new TextEncoder().encode(s(values.input)))) },
  { slug: 'base64url-encode', name: 'Base64 URL Encoder', desc: 'Encode text with the URL-safe Base64 alphabet used by JWT and web APIs.', fields: [area('input', 'Text to encode', 'HateMyPDF')], run: (values) => btoa(String.fromCharCode(...new TextEncoder().encode(s(values.input)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') },
  { slug: 'base64url-decode', name: 'Base64 URL Decoder', desc: 'Decode URL-safe Base64 back into readable UTF-8 text.', fields: [area('input', 'Base64 URL', 'SGF0ZU15UERG')], run: (values) => { const cleanInput = s(values.input).replace(/-/g, '+').replace(/_/g, '/'); const padded = cleanInput + '='.repeat((4 - cleanInput.length % 4) % 4); return new TextDecoder().decode(Uint8Array.from(atob(padded), (char) => char.charCodeAt(0))); } },
  { slug: 'ascii85-encode', name: 'ASCII85 Encoder', desc: 'Encode binary text as Adobe ASCII85 for PDF and PostScript pipelines.', fields: [area('input', 'Text to encode', 'HateMyPDF')], run: (values) => { const bytes = new TextEncoder().encode(s(values.input)); let output = ''; for (let index = 0; index < bytes.length; index += 4) { const chunk = Array.from(bytes.slice(index, index + 4)); const length = chunk.length; while (chunk.length < 4) chunk.push(0); let value = chunk.reduce((total, byte) => total * 256 + byte, 0); if (value === 0 && length === 4) { output += 'z'; continue; } const chars: string[] = []; for (let pos = 0; pos < 5; pos += 1) { chars.unshift(String.fromCharCode(value % 85 + 33)); value = Math.floor(value / 85); } output += chars.join('').slice(0, length + 1); } return output + '~>'; } },
  { slug: 'ascii85-decode', name: 'ASCII85 Decoder', desc: 'Decode Adobe ASCII85 text back into readable UTF-8 content.', fields: [area('input', 'ASCII85', 'HateMyPDF')], run: (values) => { const cleanInput = s(values.input).replace(/^<~|~>$/g, '').replace(/\s+/g, ''); const bytes: number[] = []; for (let index = 0; index < cleanInput.length; index += 5) { const chunk = cleanInput.slice(index, index + 5); if (chunk === 'z') { bytes.push(0, 0, 0, 0); continue; } const padded = chunk.padEnd(5, 'u'); let value = 0; for (const char of padded) value = value * 85 + (char.charCodeAt(0) - 33); const group = [Math.floor(value / 16777216) % 256, Math.floor(value / 65536) % 256, Math.floor(value / 256) % 256, value % 256]; bytes.push(...group.slice(0, chunk.length - 1)); } return new TextDecoder().decode(new Uint8Array(bytes)); } },
  { slug: 'decimal-to-binary', name: 'Decimal to Binary', desc: 'Convert a decimal integer to its binary representation.', fields: [numField('value', 'Decimal number', 42, { step: 1 })], run: (values) => Math.trunc(n(values.value)).toString(2) },
  { slug: 'binary-to-decimal', name: 'Binary to Decimal', desc: 'Convert a binary value to a decimal integer.', fields: [textField('value', 'Binary number', '101010', { mono: true })], run: (values) => { if (!/^[01]+$/.test(s(values.value).trim())) throw new Error('Use only 0 and 1.'); return String(Number.parseInt(s(values.value).trim(), 2)); } },
  { slug: 'decimal-to-hex', name: 'Decimal to Hex', desc: 'Convert a decimal integer to lowercase hexadecimal.', fields: [numField('value', 'Decimal number', 255, { step: 1 })], run: (values) => Math.trunc(n(values.value)).toString(16) },
  { slug: 'hex-to-decimal', name: 'Hex to Decimal', desc: 'Convert a hexadecimal value to a decimal integer.', fields: [textField('value', 'Hex value', 'ff', { mono: true })], run: (values) => { if (!/^[0-9a-f]+$/i.test(s(values.value).trim())) throw new Error('Use only hexadecimal digits 0-9 and a-f.'); return String(Number.parseInt(s(values.value).trim(), 16)); } },
  { slug: 'decimal-to-octal', name: 'Decimal to Octal', desc: 'Convert a decimal integer to octal notation.', fields: [numField('value', 'Decimal number', 64, { step: 1 })], run: (values) => Math.trunc(n(values.value)).toString(8) },
  { slug: 'octal-to-decimal', name: 'Octal to Decimal', desc: 'Convert an octal value to a decimal integer.', fields: [textField('value', 'Octal value', '100', { mono: true })], run: (values) => { if (!/^[0-7]+$/.test(s(values.value).trim())) throw new Error('Use only digits 0-7.'); return String(Number.parseInt(s(values.value).trim(), 8)); } },
  { slug: 'utf8-encode', name: 'UTF-8 Encoder', desc: 'Show the UTF-8 bytes behind any text as space-separated hex values.', fields: [area('input', 'Text', 'HateMyPDF')], run: (values) => Array.from(new TextEncoder().encode(s(values.input))).map((byte) => byte.toString(16).padStart(2, '0')).join(' ') },
  { slug: 'utf8-decode', name: 'UTF-8 Decoder', desc: 'Decode space-separated UTF-8 hex bytes back into text.', fields: [area('input', 'Hex bytes', '48 61 74 65 4d 79 50 44 46')], run: (values) => { const bytes = s(values.input).trim().split(/\s+/).map((byte) => Number.parseInt(byte, 16)); if (bytes.some((byte) => !Number.isInteger(byte))) throw new Error('Use hexadecimal bytes separated by spaces.'); return new TextDecoder().decode(new Uint8Array(bytes)); } },
  { slug: 'utf16-encode', name: 'UTF-16 Encoder', desc: 'Encode text as UTF-16 code units in hexadecimal.', fields: [area('input', 'Text', 'HateMyPDF')], run: (values) => Array.from(s(values.input)).map((char) => char.charCodeAt(0).toString(16).padStart(4, '0')).join(' ') },
  { slug: 'utf16-decode', name: 'UTF-16 Decoder', desc: 'Decode space-separated UTF-16 hex code units into text.', fields: [area('input', 'UTF-16 units', '0048 0061 0074 0065')], run: (values) => s(values.input).trim().split(/\s+/).map((unit) => String.fromCharCode(Number.parseInt(unit, 16))).join('') },
  { slug: 'url-parse', name: 'URL Parser', desc: 'Break a URL into protocol, host, path, query and fragment components.', fields: [textField('url', 'URL', 'https://example.com/docs?page=2#start')], run: (values) => { const url = new URL(s(values.url)); return ['Protocol: ' + url.protocol, 'Host: ' + url.host, 'Path: ' + url.pathname, 'Query: ' + url.search, 'Fragment: ' + url.hash, 'Origin: ' + url.origin].join('\n'); } },
  { slug: 'cookie-parse', name: 'Cookie Parser', desc: 'Split a Cookie header into readable name and value pairs.', fields: [area('input', 'Cookie header', 'theme=dark; session=abc123')], run: (values) => s(values.input).split(';').map((part) => part.trim()).filter(Boolean).map((part) => { const index = part.indexOf('='); return (index < 0 ? part : part.slice(0, index)) + ' = ' + (index < 0 ? '' : part.slice(index + 1)); }).join('\n') },
  { slug: 'basic-auth-generate', name: 'Basic Auth Header Generator', desc: 'Build an Authorization: Basic header from a username and password.', fields: [textField('username', 'Username', 'admin'), textField('password', 'Password', 'secret')], run: (values) => 'Authorization: Basic ' + btoa(s(values.username) + ':' + s(values.password)) },
  { slug: 'basic-auth-decode', name: 'Basic Auth Header Decoder', desc: 'Decode a Basic Authorization header into its username and password.', fields: [textField('header', 'Authorization header', 'Basic YWRtaW46c2VjcmV0')], run: (values) => { const encoded = s(values.header).replace(/^Basic\s+/i, ''); const decoded = atob(encoded); const index = decoded.indexOf(':'); return 'Username: ' + (index < 0 ? decoded : decoded.slice(0, index)) + '\nPassword: ' + (index < 0 ? '' : decoded.slice(index + 1)); } },
  { slug: 'random-token', name: 'Random Token Generator', desc: 'Create a cryptographically random token with the length and alphabet you choose.', fields: [numField('length', 'Length', 32, { min: 8, max: 256, step: 1 }), selectField('alphabet', 'Alphabet', 'alphanumeric', [{ value: 'alphanumeric', label: 'Letters and numbers' }, { value: 'hex', label: 'Hexadecimal' }, { value: 'base64url', label: 'Base64 URL' }])], run: (values) => { const length = Math.max(1, Math.min(512, n(values.length, 32))); const alphabet = s(values.alphabet) === 'hex' ? '0123456789abcdef' : s(values.alphabet) === 'base64url' ? 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_' : 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'; const bytes = new Uint32Array(length); crypto.getRandomValues(bytes); return Array.from(bytes, (value) => alphabet[value % alphabet.length]).join(''); } },
  { slug: 'uuid-validate', name: 'UUID Validator', desc: 'Check whether a string is a valid RFC 4122 UUID and identify its version.', fields: [textField('value', 'UUID', '123e4567-e89b-12d3-a456-426614174000')], run: (values) => { const value = s(values.value).trim(); const match = value.match(/^[0-9a-f]{8}-[0-9a-f]{4}-([0-9a-f])[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i); return match ? 'Valid UUID, version ' + match[1] + '.' : 'Not a valid RFC 4122 UUID.'; } },

  { slug: 'css-beautifier', name: 'CSS Beautifier', desc: 'Expand compact CSS into one declaration per line with consistent indentation.', fields: [area('input', 'CSS', 'body{margin:0;color:#fff}')], run: (values) => s(values.input).replace(/\s*\{\s*/g, ' {\n  ').replace(/;\s*/g, ';\n  ').replace(/\s*\}/g, '\n}\n').replace(/\n\s*\n/g, '\n').trim() },
  { slug: 'css-gradient', name: 'CSS Gradient Generator', desc: 'Build a ready-to-paste linear or radial gradient with two colours and an angle.', fields: [selectField('type', 'Gradient type', 'linear', [{ value: 'linear', label: 'Linear' }, { value: 'radial', label: 'Radial' }]), numField('angle', 'Angle', 135, { min: 0, max: 360, step: 1, suffix: ' deg' }), textField('from', 'Start colour', '#22c55e'), textField('to', 'End colour', '#06130a')], run: (values) => { const type = s(values.type) === 'radial' ? 'radial-gradient(circle, ' + s(values.from) + ', ' + s(values.to) + ')' : 'linear-gradient(' + n(values.angle, 135) + 'deg, ' + s(values.from) + ', ' + s(values.to) + ')'; return 'background: ' + type + ';'; } },
  { slug: 'box-shadow-generator', name: 'Box Shadow Generator', desc: 'Compose a CSS box-shadow from offset, blur, spread, colour and inset values.', fields: [numField('x', 'Horizontal offset', 0, { step: 1, half: true }), numField('y', 'Vertical offset', 8, { step: 1, half: true }), numField('blur', 'Blur', 24, { min: 0, step: 1, half: true }), numField('spread', 'Spread', -4, { step: 1, half: true }), textField('color', 'Colour', 'rgba(0,0,0,0.35)'), boolField('inset', 'Inset shadow')], run: (values) => 'box-shadow: ' + (values.inset ? 'inset ' : '') + [n(values.x), n(values.y), n(values.blur), n(values.spread)].map((value) => value + 'px').join(' ') + ' ' + s(values.color, 'rgba(0,0,0,0.35)') + ';' },
  { slug: 'border-radius-generator', name: 'Border Radius Generator', desc: 'Generate a border-radius declaration with independent corner values.', fields: [numField('topLeft', 'Top left', 16, { min: 0, step: 1, half: true }), numField('topRight', 'Top right', 16, { min: 0, step: 1, half: true }), numField('bottomRight', 'Bottom right', 16, { min: 0, step: 1, half: true }), numField('bottomLeft', 'Bottom left', 16, { min: 0, step: 1, half: true })], run: (values) => 'border-radius: ' + [values.topLeft, values.topRight, values.bottomRight, values.bottomLeft].map((value) => n(value) + 'px').join(' ') + ';' },
  { slug: 'aspect-ratio', name: 'Aspect Ratio Calculator', desc: 'Simplify a width and height into the nearest common aspect ratio and CSS value.', fields: [numField('width', 'Width', 1920, { min: 1, step: 1, half: true }), numField('height', 'Height', 1080, { min: 1, step: 1, half: true })], run: (values) => { const width = Math.max(1, Math.round(n(values.width))); const height = Math.max(1, Math.round(n(values.height))); const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a; const divisor = gcd(width, height); return 'Ratio: ' + (width / divisor) + ':' + (height / divisor) + '\nCSS: aspect-ratio: ' + (width / divisor) + ' / ' + (height / divisor) + ';\nDecimal: ' + (width / height).toFixed(4); } },
  { slug: 'svg-to-data-uri', name: 'SVG to Data URI', desc: 'Turn inline SVG markup into a compact data URI for CSS backgrounds and images.', fields: [area('input', 'SVG markup', '<svg xmlns="http://www.w3.org/2000/svg"><circle r="10"/></svg>')], run: (values) => 'data:image/svg+xml,' + encodeURIComponent(s(values.input).trim()).replace(/%20/g, ' ') },
  { slug: 'data-uri-to-svg', name: 'Data URI to SVG', desc: 'Decode an SVG data URI back into editable SVG markup.', fields: [area('input', 'SVG data URI', 'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%3E%3C%2Fsvg%3E')], run: (values) => { const input = s(values.input).trim(); const comma = input.indexOf(','); if (comma < 0) throw new Error('That does not look like a data URI.'); return decodeURIComponent(input.slice(comma + 1)); } },
  { slug: 'html-minify', name: 'HTML Minifier', desc: 'Remove HTML comments and unnecessary whitespace between tags.', fields: [area('input', 'HTML', '<div>\n  <p> Hello </p>\n</div>')], run: (values) => s(values.input).replace(/<!--[\s\S]*?-->/g, '').replace(/>\s+</g, '><').trim() },
  { slug: 'rgb-to-hex', name: 'RGB to Hex', desc: 'Convert red, green and blue channel values into a hex colour.', fields: [numField('red', 'Red', 34, { min: 0, max: 255, step: 1, half: true }), numField('green', 'Green', 197, { min: 0, max: 255, step: 1, half: true }), numField('blue', 'Blue', 94, { min: 0, max: 255, step: 1, half: true })], run: (values) => rgbToHex(n(values.red), n(values.green), n(values.blue)) },
  { slug: 'hex-to-rgb', name: 'Hex to RGB', desc: 'Convert a hex colour into red, green and blue channels.', fields: [textField('value', 'Hex colour', '#22c55e')], run: (values) => { const [red, green, blue] = parseHex(s(values.value)); return 'rgb(' + red + ', ' + green + ', ' + blue + ')'; } },
  { slug: 'hsl-to-hex', name: 'HSL to Hex', desc: 'Convert hue, saturation and lightness into a hex colour.', fields: [numField('hue', 'Hue', 142, { min: 0, max: 360, step: 1, half: true }), numField('saturation', 'Saturation', 71, { min: 0, max: 100, step: 1, half: true }), numField('lightness', 'Lightness', 45, { min: 0, max: 100, step: 1, half: true })], run: (values) => rgbToHex(...hslToRgb(n(values.hue), n(values.saturation), n(values.lightness))) },
  { slug: 'hex-to-hsl', name: 'Hex to HSL', desc: 'Convert a hex colour into hue, saturation and lightness values.', fields: [textField('value', 'Hex colour', '#22c55e')], run: (values) => { const [hue, saturation, lightness] = rgbToHsl(...parseHex(s(values.value))); return 'hsl(' + hue + ', ' + saturation + '%, ' + lightness + '%)'; } },
  { slug: 'color-contrast', name: 'Colour Contrast Checker', desc: 'Calculate WCAG contrast between text and background colours and show AA and AAA results.', fields: [textField('foreground', 'Text colour', '#ffffff'), textField('background', 'Background colour', '#0e0f10')], run: (values) => { const ratio = contrastRatio(s(values.foreground), s(values.background)); return 'Contrast ratio: ' + ratio.toFixed(2) + ':1\nNormal text AA: ' + (ratio >= 4.5 ? 'pass' : 'fail') + '\nNormal text AAA: ' + (ratio >= 7 ? 'pass' : 'fail') + '\nLarge text AA: ' + (ratio >= 3 ? 'pass' : 'fail') + '\nLarge text AAA: ' + (ratio >= 4.5 ? 'pass' : 'fail'); } },

  { slug: 'ipv4-to-integer', name: 'IPv4 to Integer', desc: 'Convert a dotted IPv4 address into its 32-bit decimal integer.', fields: [textField('value', 'IPv4 address', '192.168.1.1')], run: (values) => { const parts = s(values.value).trim().split('.').map(Number); if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) throw new Error('Enter a valid IPv4 address.'); return String(parts.reduce((total, part) => total * 256 + part, 0)); } },
  { slug: 'integer-to-ipv4', name: 'Integer to IPv4', desc: 'Convert a 32-bit integer back into a dotted IPv4 address.', fields: [numField('value', 'Integer', 3232235777, { min: 0, step: 1 })], run: (values) => { const value = Math.max(0, Math.min(4294967295, Math.trunc(n(values.value)))); return [value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255].join('.'); } },
  { slug: 'cidr-to-range', name: 'CIDR to IP Range', desc: 'Expand a CIDR block into its network, broadcast, first and last usable addresses.', fields: [textField('value', 'CIDR block', '192.168.1.0/24')], run: (values) => { const [address, bitsRaw] = s(values.value).trim().split('/'); const parts = address.split('.').map(Number); const bits = Number(bitsRaw); if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255) || !Number.isInteger(bits) || bits < 0 || bits > 32) throw new Error('Use a CIDR block such as 192.168.1.0/24.'); const ip = parts.reduce((total, part) => total * 256 + part, 0); const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0; const network = (ip & mask) >>> 0; const broadcast = (network | (~mask >>> 0)) >>> 0; const toIp = (value: number): string => [value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255].join('.'); return ['Network: ' + toIp(network), 'Broadcast: ' + toIp(broadcast), 'First usable: ' + toIp(network + 1), 'Last usable: ' + toIp(broadcast - 1), 'Addresses: ' + 2 ** (32 - bits), 'Usable hosts: ' + Math.max(0, 2 ** (32 - bits) - 2)].join('\n'); } },
  { slug: 'mac-format', name: 'MAC Address Formatter', desc: 'Normalise a MAC address to colon, dash or Cisco dot notation.', fields: [textField('value', 'MAC address', '00:1A:2B:3C:4D:5E'), selectField('style', 'Format', 'colon', [{ value: 'colon', label: '00:1A:2B:3C:4D:5E' }, { value: 'dash', label: '00-1A-2B-3C-4D-5E' }, { value: 'dot', label: '001a.2b3c.4d5e' }, { value: 'plain', label: '001A2B3C4D5E' }])], run: (values) => { const hex = s(values.value).replace(/[^0-9a-f]/gi, '').toUpperCase(); if (hex.length !== 12) throw new Error('Enter a 12-digit MAC address.'); const pairs = hex.match(/.{2}/g) || []; return s(values.style) === 'dash' ? pairs.join('-') : s(values.style) === 'dot' ? pairs.join('').toLowerCase().match(/.{4}/g)?.join('.') || '' : s(values.style) === 'plain' ? hex : pairs.join(':'); } },
  { slug: 'filename-sanitize', name: 'Filename Sanitizer', desc: 'Make a filename safe across Windows, macOS and Linux by removing reserved characters.', fields: [textField('value', 'Filename', 'My report: final?.pdf')], run: (values) => { const name = s(values.value).replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-').replace(/\s+/g, '-').replace(/-+/g, '-').replace(/^[. -]+|[. -]+$/g, ''); const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i; return (reserved.test(name) ? '_' + name : name) || 'untitled'; } },
  { slug: 'line-ending-convert', name: 'Line Ending Converter', desc: 'Switch text between LF, CRLF and CR line endings for different platforms.', fields: [area('input', 'Text', 'first\nsecond\nthird'), selectField('style', 'Line endings', 'crlf', [{ value: 'lf', label: 'LF (macOS, Linux)' }, { value: 'crlf', label: 'CRLF (Windows)' }, { value: 'cr', label: 'CR (classic Mac)' }])], run: (values) => { const normalized = s(values.input).replace(/\r\n?/g, '\n'); return s(values.style) === 'crlf' ? normalized.replace(/\n/g, '\r\n') : s(values.style) === 'cr' ? normalized.replace(/\n/g, '\r') : normalized; } },
];

export const devPresetTools: Tool[] = ops.map((entry) => ({
  slug: entry.slug,
  name: entry.name,
  category: 'dev',
  desc: entry.desc,
  kind: 'text',
  action: entry.name,
  fields: entry.fields,
}));

export { ops as devOps };
