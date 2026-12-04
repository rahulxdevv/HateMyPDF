/* Runners for the expanded catalog: data, text, CSS, finance, security and documents. */
import type { RunContext, RunResult, Metric } from '../../../lib/tools/types';
import { escapeHtml, escapeXml, fileBase, formatBytes } from '../util';
import { createInvoice } from './invoice';

const s = (value: unknown, fallback = ''): string => (value === undefined || value === null ? fallback : String(value));
const n = (value: unknown, fallback = 0): number => {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  return Number.isFinite(parsed) ? parsed : fallback;
};
const b = (value: unknown, fallback = false): boolean =>
  value === undefined || value === null ? fallback : typeof value === 'boolean' ? value : value === 'true';
const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

function textResult(
  text: string,
  label: string,
  meta: Metric[] = [],
  note?: string,
  downloadName = 'hatemypdf-result.txt',
  mime = 'text/plain',
): RunResult {
  return { kind: 'text', text, label, meta, note, downloadName, mime };
}

function money(value: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(value);
}

function percentile(value: number, digits = 2): string {
  return (value * 100).toFixed(digits).replace(/\.0+$/, '') + '%';
}

/* ---------- CSV ---------- */

interface TableData {
  header: string[];
  rows: string[][];
  width: number;
  delimiter: string;
  hasHeader: boolean;
}

function delimiterOf(value: unknown): string {
  const raw = s(value, ',');
  if (raw === '\\t' || raw === 'tab') return '\t';
  return raw || ',';
}

function parseCsv(input: string, delimiter: string): string[][] {
  const text = input.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"' && field.length === 0) {
      quoted = true;
    } else if (char === delimiter) {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (char !== '\r') {
      field += char;
    }
  }
  row.push(field);
  rows.push(row);
  while (rows.length && rows[rows.length - 1].every((cell) => cell === '')) rows.pop();
  return rows;
}

function quoteCsv(value: string, delimiter: string): string {
  if (value.includes(delimiter) || value.includes('"') || value.includes('\n') || value.includes('\r')) {
    return '"' + value.replace(/"/g, '""') + '"';
  }
  return value;
}

function stringifyCsv(rows: string[][], delimiter: string): string {
  return rows.map((row) => row.map((cell) => quoteCsv(cell, delimiter)).join(delimiter)).join('\n');
}

function inferZodSchema(values: unknown[], depth = 0): string {
  if (depth > 24) return 'z.unknown()';
  const nullable = values.some((value) => value === null);
  const present = values.filter((value) => value !== null && value !== undefined);
  if (!present.length) return 'z.null()';

  const kinds = new Set(present.map((value) => Array.isArray(value) ? 'array' : typeof value));
  const schemas: string[] = [];
  for (const kind of kinds) {
    const group = present.filter((value) => (Array.isArray(value) ? 'array' : typeof value) === kind);
    if (kind === 'string') schemas.push('z.string()');
    else if (kind === 'number') schemas.push('z.number()');
    else if (kind === 'boolean') schemas.push('z.boolean()');
    else if (kind === 'array') {
      const items = group.flatMap((value) => value as unknown[]);
      schemas.push('z.array(' + (items.length ? inferZodSchema(items, depth + 1) : 'z.unknown()') + ')');
    } else if (kind === 'object') {
      const objects = group as Record<string, unknown>[];
      const keys = [...new Set(objects.flatMap((value) => Object.keys(value)))];
      const indent = ' '.repeat((depth + 1) * 2);
      const closingIndent = ' '.repeat(depth * 2);
      const fields = keys.map((key) => {
        const samples = objects.filter((value) => Object.prototype.hasOwnProperty.call(value, key)).map((value) => value[key]);
        const optional = samples.length < objects.length ? '.optional()' : '';
        return indent + JSON.stringify(key) + ': ' + inferZodSchema(samples, depth + 1) + optional + ',';
      });
      schemas.push(fields.length ? 'z.object({\n' + fields.join('\n') + '\n' + closingIndent + '})' : 'z.object({})');
    } else schemas.push('z.unknown()');
  }
  const schema = schemas.length === 1 ? schemas[0] : 'z.union([' + schemas.join(', ') + '])';
  return nullable ? schema + '.nullable()' : schema;
}

async function readTable(ctx: RunContext): Promise<TableData> {
  const file = ctx.files[0];
  if (!file) throw new Error('Choose a CSV file first.');
  const delimiter = delimiterOf(ctx.values.delimiter);
  const parsed = parseCsv(await file.text(), delimiter);
  if (!parsed.length) throw new Error('This CSV file is empty.');
  const hasHeader = b(ctx.values.header, true);
  const header = hasHeader ? [...(parsed.shift() || [])] : [];
  let width = header.length;
  for (const row of parsed) width = Math.max(width, row.length);
  width = Math.max(width, 1);
  while (header.length < width) header.push('Column ' + (header.length + 1));
  const rows = parsed.map((row) => {
    const copy = [...row];
    while (copy.length < width) copy.push('');
    return copy;
  });
  return { header: header.map((cell, index) => cell.trim() || 'Column ' + (index + 1)), rows, width, delimiter, hasHeader };
}

function columnIndex(input: unknown, table: TableData): number {
  const raw = s(input).trim();
  if (!raw) return -1;
  if (/^\d+$/.test(raw)) {
    const index = Number(raw) - 1;
    if (index >= 0 && index < table.width) return index;
    throw new Error('Column ' + raw + ' is outside this file.');
  }
  const index = table.header.findIndex((cell) => cell.toLowerCase() === raw.toLowerCase());
  if (index < 0) throw new Error('No column named "' + raw + '" was found.');
  return index;
}

type ColumnType = 'Number' | 'Date' | 'Boolean' | 'Text';
function inferType(values: string[]): ColumnType {
  const filled = values.filter((value) => value.trim() !== '');
  if (!filled.length) return 'Text';
  if (filled.every((value) => /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(value.trim()))) return 'Number';
  if (filled.every((value) => /^\d{4}-\d{2}-\d{2}/.test(value.trim()))) return 'Date';
  if (filled.every((value) => /^(true|false|yes|no)$/i.test(value.trim()))) return 'Boolean';
  return 'Text';
}

/* ---------- Cryptography helpers ---------- */

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

function randomInt(max: number): number {
  const limit = Math.floor(0xFFFFFFFF / max) * max;
  const buffer = new Uint32Array(1);
  do {
    crypto.getRandomValues(buffer);
  } while (buffer[0] >= limit);
  return buffer[0] % max;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function deriveFileKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 210000, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

const FILE_MAGIC = new TextEncoder().encode('HMPDF1');

/* ---------- CSS helpers ---------- */

function hexChannels(hex: string): [number, number, number] {
  const value = hex.replace('#', '');
  const full = value.length === 3 ? value.split('').map((char) => char + char).join('') : value.padEnd(6, '0').slice(0, 6);
  const parsed = Number.parseInt(full, 16);
  return [(parsed >> 16) & 255, (parsed >> 8) & 255, parsed & 255];
}

function rgba(hex: string, alpha: number): string {
  const [red, green, blue] = hexChannels(hex);
  return 'rgba(' + red + ', ' + green + ', ' + blue + ', ' + Math.round(alpha * 100) / 100 + ')';
}

/* ---------- QR helper ---------- */

async function qrResult(text: string, name: string): Promise<RunResult> {
  const { default: QRCode } = await import('qrcode');
  const svg = await QRCode.toString(text, {
    type: 'svg', width: 720, margin: 2, errorCorrectionLevel: 'M',
    color: { dark: '#0e0f10', light: '#ffffff' },
  });
  return {
    kind: 'file', blob: new Blob([svg], { type: 'image/svg+xml' }), name, mime: 'image/svg+xml', preview: 'image',
    label: 'QR code', note: 'The code is generated locally. Scan it with a phone camera before printing.',
    meta: [{ label: 'Payload', value: String(text.length) + ' characters' }],
  };
}

/* ---------- Runners ---------- */

export const expandedRunners: Record<string, (ctx: RunContext) => Promise<RunResult>> = {
  async 'csv-analyzer'(ctx) {
    const table = await readTable(ctx);
    ctx.progress('Profiling ' + table.rows.length + ' rows');
    const rows: (string | number)[][] = [];
    for (let index = 0; index < table.width; index += 1) {
      const values = table.rows.map((row) => row[index]);
      const filled = values.filter((value) => value.trim() !== '').length;
      const unique = new Set(values.map((value) => value.trim()).filter(Boolean)).size;
      const example = values.find((value) => value.trim() !== '') || '';
      rows.push([
        table.header[index], inferType(values), filled, values.length - filled, unique,
        example.length > 34 ? example.slice(0, 31) + '...' : example,
      ]);
    }
    return {
      kind: 'table', columns: ['Column', 'Type', 'Filled', 'Missing', 'Unique', 'Example'], rows,
      label: 'Column profile',
      meta: [
        { label: 'Rows', value: String(table.rows.length) },
        { label: 'Columns', value: String(table.width) },
        { label: 'Delimiter', value: table.delimiter === '\t' ? 'Tab' : table.delimiter },
      ],
      note: 'Types are inferred from the values present. Dates are recognised by an ISO-style prefix.',
      downloadName: 'hatemypdf-csv-profile.csv', mime: 'text/csv',
    };
  },

  async 'csv-cleaner'(ctx) {
    const table = await readTable(ctx);
    let rows = table.rows.map((row) => row.map((cell) => (b(ctx.values.trim, true) ? cell.trim() : cell)));
    if (b(ctx.values.removeEmpty, true)) rows = rows.filter((row) => row.some((cell) => cell.trim() !== ''));
    if (b(ctx.values.dedupe)) {
      const seen = new Set<string>();
      rows = rows.filter((row) => {
        const key = row.join('\u001f');
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    const output = [table.header, ...rows];
    const csv = stringifyCsv(output, table.delimiter);
    return textResult(csv, 'Cleaned CSV', [
      { label: 'Rows kept', value: String(rows.length) },
      { label: 'Rows removed', value: String(table.rows.length - rows.length) },
      { label: 'Columns', value: String(table.width) },
    ], 'The header row is preserved. Check the result before importing it into another system.', 'hatemypdf-cleaned.csv', 'text/csv');
  },

  async 'csv-duplicates'(ctx) {
    const table = await readTable(ctx);
    const index = columnIndex(ctx.values.column, table);
    const keyFor = (row: string[]): string => (index >= 0 ? row[index] : row.join('\u001f'));
    const counts = new Map<string, number>();
    for (const row of table.rows) {
      const key = keyFor(row);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const duplicateRows = table.rows.filter((row) => (counts.get(keyFor(row)) || 0) > 1);
    if (s(ctx.values.mode, 'report') === 'remove') {
      const seen = new Set<string>();
      const kept = table.rows.filter((row) => {
        const key = keyFor(row);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      const csv = stringifyCsv([table.header, ...kept], table.delimiter);
      return textResult(csv, 'Deduplicated CSV', [
        { label: 'Rows kept', value: String(kept.length) },
        { label: 'Duplicates removed', value: String(table.rows.length - kept.length) },
      ], index >= 0 ? 'Only the first row for each value in "' + table.header[index] + '" is kept.' : 'Only the first copy of each identical row is kept.', 'hatemypdf-deduplicated.csv', 'text/csv');
    }
    if (!duplicateRows.length) {
      return textResult('No duplicate ' + (index >= 0 ? 'values in "' + table.header[index] + '"' : 'rows') + ' were found.', 'No duplicates', [
        { label: 'Rows checked', value: String(table.rows.length) },
      ]);
    }
    return {
      kind: 'table', columns: [...table.header, 'Occurrences'],
      rows: duplicateRows.map((row) => [...row, counts.get(keyFor(row)) || 0]),
      label: 'Duplicate rows',
      meta: [
        { label: 'Duplicate rows', value: String(duplicateRows.length) },
        { label: 'Unique keys', value: String(counts.size) },
      ],
      note: index >= 0 ? 'Rows sharing a value in "' + table.header[index] + '" are listed.' : 'Rows with an identical set of values are listed.',
    };
  },

  async 'csv-split-column'(ctx) {
    const table = await readTable(ctx);
    const index = columnIndex(ctx.values.column, table);
    const choice = s(ctx.values.separator, 'space');
    const splitAt = choice === 'space' ? ' ' : choice === 'comma' ? ',' : choice === 'dash' ? '-' : choice === 'semicolon' ? ';' : choice === 'slash' ? '/' : choice === 'pipe' ? '|' : choice;
    if (!splitAt) throw new Error('Choose a separator.');
    const splitRows = table.rows.map((row) => row[index].split(splitAt).map((part) => part.trim()));
    const extra = Math.max(1, ...splitRows.map((parts) => parts.length));
    const requested = s(ctx.values.headers).split(',').map((value) => value.trim()).filter(Boolean);
    const names = Array.from({ length: extra }, (_, position) => requested[position] || table.header[index] + ' ' + (position + 1));
    const outputHeader = [...table.header.slice(0, index), ...names, ...table.header.slice(index + 1)];
    const output = table.rows.map((row, rowIndex) => {
      const parts = splitRows[rowIndex];
      const filled = [...parts, ...Array.from({ length: extra - parts.length }, () => '')];
      return [...row.slice(0, index), ...filled, ...row.slice(index + 1)];
    });
    return textResult(stringifyCsv([outputHeader, ...output], table.delimiter), 'Split CSV', [
      { label: 'Rows', value: String(output.length) },
      { label: 'New columns', value: String(extra) },
    ], 'Empty parts are kept as empty cells.', 'hatemypdf-split-column.csv', 'text/csv');
  },

  async 'csv-merge-columns'(ctx) {
    const table = await readTable(ctx);
    const requested = s(ctx.values.columns).split(',').map((value) => value.trim()).filter(Boolean);
    if (requested.length < 2) throw new Error('Name at least two columns to merge.');
    const indexes = requested.map((value) => columnIndex(value, table));
    const separator = s(ctx.values.separator, ' ');
    const header = s(ctx.values.name, 'Combined').trim() || 'Combined';
    const rows = table.rows.map((row) => [...row, indexes.map((index) => row[index]).filter((value) => value.trim() !== '').join(separator)]);
    return textResult(stringifyCsv([[...table.header, header], ...rows], table.delimiter), 'Merged CSV', [
      { label: 'Rows', value: String(rows.length) },
      { label: 'Merged columns', value: String(indexes.length) },
    ], 'The merged column is added at the end; the source columns are left in place.', 'hatemypdf-merged-columns.csv', 'text/csv');
  },

  async 'csv-chart'(ctx) {
    const table = await readTable(ctx);
    const xIndex = columnIndex(ctx.values.x, table);
    const yIndex = columnIndex(ctx.values.y, table);
    if (xIndex < 0 || yIndex < 0) throw new Error('Choose both a label column and a value column.');
    const points = table.rows
      .map((row) => ({ label: row[xIndex], value: Number.parseFloat(row[yIndex].replace(/[$,%\s]/g, '')) }))
      .filter((point) => Number.isFinite(point.value));
    if (!points.length) throw new Error('The value column does not contain any numbers.');
    const data = points.slice(0, 60);
    const width = 900;
    const height = 520;
    const left = 74;
    const right = 36;
    const top = 58;
    const bottom = 72;
    const chartWidth = width - left - right;
    const chartHeight = height - top - bottom;
    const values = data.map((point) => point.value);
    const min = Math.min(0, ...values);
    const max = Math.max(...values, 1);
    const span = max - min || 1;
    const yFor = (value: number): number => top + chartHeight - ((value - min) / span) * chartHeight;
    const title = escapeXml(s(ctx.values.title, 'CSV chart'));
    const parts: string[] = [
      '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '" role="img">',
      '<rect width="100%" height="100%" fill="#0e0f10"/>',
      '<text x="' + left + '" y="34" fill="#ffffff" font-family="sans-serif" font-size="18">' + title + '</text>',
    ];
    for (let line = 0; line <= 4; line += 1) {
      const value = min + (span / 4) * line;
      const y = yFor(value);
      parts.push('<line x1="' + left + '" y1="' + y + '" x2="' + (width - right) + '" y2="' + y + '" stroke="#ffffff" stroke-opacity="0.09"/>');
      parts.push('<text x="' + (left - 12) + '" y="' + (y + 4) + '" fill="#a3a3a3" font-family="sans-serif" font-size="11" text-anchor="end">' + escapeXml(value.toLocaleString('en-US', { maximumFractionDigits: 1 })) + '</text>');
    }
    if (s(ctx.values.type, 'bar') === 'line') {
      const coordinates = data.map((point, index) => {
        const x = left + (data.length === 1 ? chartWidth / 2 : (index / (data.length - 1)) * chartWidth);
        return x + ',' + yFor(point.value);
      }).join(' ');
      parts.push('<polyline points="' + coordinates + '" fill="none" stroke="#22c55e" stroke-width="2.5" stroke-linejoin="round"/>');
      data.forEach((point, index) => {
        const x = left + (data.length === 1 ? chartWidth / 2 : (index / (data.length - 1)) * chartWidth);
        parts.push('<circle cx="' + x + '" cy="' + yFor(point.value) + '" r="3.5" fill="#22c55e"/>');
      });
    } else {
      const step = chartWidth / Math.max(1, data.length);
      const barWidth = Math.max(2, step * 0.62);
      data.forEach((point, index) => {
        const x = left + index * step + (step - barWidth) / 2;
        const y = yFor(Math.max(0, point.value));
        const zero = yFor(0);
        parts.push('<rect x="' + x + '" y="' + Math.min(y, zero) + '" width="' + barWidth + '" height="' + Math.max(1, Math.abs(zero - y)) + '" rx="2" fill="#22c55e"/>');
      });
    }
    data.forEach((point, index) => {
      if (index % Math.max(1, Math.ceil(data.length / 12)) !== 0) return;
      const x = left + (data.length === 1 ? chartWidth / 2 : (index / Math.max(1, data.length - 1)) * chartWidth);
      const label = point.label.length > 18 ? point.label.slice(0, 15) + '...' : point.label;
      parts.push('<text x="' + x + '" y="' + (height - bottom + 24) + '" fill="#a3a3a3" font-family="sans-serif" font-size="11" text-anchor="middle">' + escapeXml(label) + '</text>');
    });
    parts.push('<text x="' + (width - right) + '" y="' + (height - 22) + '" fill="#737373" font-family="sans-serif" font-size="10" text-anchor="end">' + escapeXml(table.header[yIndex]) + '</text>');
    parts.push('</svg>');
    const blob = new Blob([parts.join('\n')], { type: 'image/svg+xml' });
    return {
      kind: 'file', blob, name: 'hatemypdf-chart.svg', mime: 'image/svg+xml', preview: 'image', label: 'SVG chart',
      meta: [
        { label: 'Data points', value: String(data.length) },
        { label: 'Range', value: min.toLocaleString('en-US') + ' to ' + max.toLocaleString('en-US') },
        { label: 'Output size', value: formatBytes(blob.size) },
      ],
      note: 'The chart is a self-contained SVG. Only the first 60 numeric rows are plotted.',
    };
  },

  async 'csv-pivot-table'(ctx) {
    const table = await readTable(ctx);
    if (!table.rows.length) throw new Error('This CSV has no data rows to summarize.');
    const groupIndex = columnIndex(ctx.values.groupBy, table);
    if (groupIndex < 0) throw new Error('Choose a column to group by.');
    const operation = s(ctx.values.operation, 'count');
    const valueIndex = operation === 'count' ? -1 : columnIndex(ctx.values.valueColumn, table);
    if (operation !== 'count' && valueIndex < 0) throw new Error('Choose a values column to summarize.');
    const groups = new Map<string, { count: number; values: number[] }>();
    for (const row of table.rows) {
      const key = row[groupIndex] || '(blank)';
      let group = groups.get(key);
      if (!group) {
        group = { count: 0, values: [] };
        groups.set(key, group);
      }
      group.count += 1;
      if (valueIndex >= 0) {
        const parsed = Number.parseFloat(row[valueIndex].replace(/[$,%\s,]/g, ''));
        if (Number.isFinite(parsed)) group.values.push(parsed);
      }
    }
    const labels: Record<string, string> = { count: 'Row count', sum: 'Sum', average: 'Average', min: 'Minimum', max: 'Maximum' };
    const rows = [...groups.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([key, group]) => {
      let result: number;
      if (operation === 'count') result = group.count;
      else {
        if (!group.values.length) return [key, ''];
        if (operation === 'sum') result = group.values.reduce((total, value) => total + value, 0);
        else if (operation === 'average') result = group.values.reduce((total, value) => total + value, 0) / group.values.length;
        else if (operation === 'min') result = Math.min(...group.values);
        else result = Math.max(...group.values);
      }
      return [key, Number(result.toFixed(6))];
    });
    if (operation !== 'count' && !rows.some((row) => typeof row[1] === 'number')) {
      throw new Error('The selected values column has no numeric values to summarize.');
    }
    const numericCount = [...groups.values()].reduce((total, group) => total + group.values.length, 0);
    return {
      kind: 'table',
      columns: [table.header[groupIndex], operation === 'count' ? 'Row count' : labels[operation] + ' of ' + table.header[valueIndex]],
      rows,
      label: 'Pivot table',
      meta: [
        { label: 'Groups', value: String(groups.size) },
        { label: 'Rows summarized', value: String(table.rows.length) },
        ...(operation === 'count' ? [] : [{ label: 'Numeric values', value: String(numericCount) }]),
      ],
      note: operation === 'count' ? 'Rows are grouped by ' + table.header[groupIndex] + '.' : 'Non-numeric cells in the values column are skipped.',
    };
  },

  async 'json-to-zod'(ctx) {
    const input = s(ctx.values.input);
    let sample: unknown;
    try {
      sample = JSON.parse(input);
    } catch (error) {
      throw new Error('Enter valid JSON. ' + (error instanceof Error ? error.message : ''));
    }
    const output = "import { z } from 'zod';\n\nexport const schema = " + inferZodSchema([sample]) + ";\nexport type Schema = z.infer<typeof schema>;";
    return {
      kind: 'text', text: output, label: 'Zod schema', language: 'typescript',
      downloadName: 'hatemypdf-schema.ts', mime: 'text/plain',
      meta: [
        { label: 'Root type', value: Array.isArray(sample) ? 'Array' : sample === null ? 'Null' : typeof sample === 'object' ? 'Object' : typeof sample },
        { label: 'Lines', value: String(output.split('\n').length) },
      ],
      note: 'Types are inferred from the sample. Add optional fields or validation constraints to match your full data model.',
    };
  },

  async 'base32-encode'(ctx) {
    const input = s(ctx.values.text);
    if (!input) throw new Error('Enter text to encode.');
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    const bytes = new TextEncoder().encode(input);
    let buffer = 0;
    let bits = 0;
    let output = '';
    for (const byte of bytes) {
      buffer = (buffer << 8) | byte;
      bits += 8;
      while (bits >= 5) {
        output += alphabet[(buffer >>> (bits - 5)) & 31];
        bits -= 5;
      }
    }
    if (bits > 0) output += alphabet[(buffer << (5 - bits)) & 31];
    while (output.length % 8 !== 0) output += '=';
    return textResult(output, 'Base32', [
      { label: 'Input bytes', value: String(bytes.length) },
      { label: 'Output length', value: String(output.length) },
    ], 'RFC 4648 Base32 with standard padding.', 'hatemypdf-base32.txt');
  },

  async 'base32-decode'(ctx) {
    const input = s(ctx.values.text).replace(/\s+/g, '').replace(/=+$/, '').toUpperCase();
    if (!input) throw new Error('Enter Base32 text to decode.');
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    let buffer = 0;
    let bits = 0;
    const bytes: number[] = [];
    for (const char of input) {
      const value = alphabet.indexOf(char);
      if (value < 0) throw new Error('"' + char + '" is not a Base32 character.');
      buffer = (buffer << 5) | value;
      bits += 5;
      if (bits >= 8) {
        bytes.push((buffer >>> (bits - 8)) & 255);
        bits -= 8;
      }
    }
    let text = '';
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes));
    } catch {
      throw new Error('The decoded bytes are not valid UTF-8 text.');
    }
    return textResult(text, 'Decoded text', [
      { label: 'Encoded length', value: String(input.length) },
      { label: 'Decoded bytes', value: String(bytes.length) },
    ], 'Padding and whitespace are ignored.', 'hatemypdf-decoded.txt');
  },

  async 'sql-minifier'(ctx) {
    const input = s(ctx.values.sql);
    if (!input.trim()) throw new Error('Paste a SQL query first.');
    let output = '';
    let quote = '';
    let pendingSpace = false;
    for (let index = 0; index < input.length; index += 1) {
      const char = input[index];
      const next = input[index + 1];
      if (quote) {
        output += char;
        if (char === quote) {
          if (next === quote) {
            output += next;
            index += 1;
          } else {
            quote = '';
          }
        }
        continue;
      }
      if (char === "'" || char === '"' || char === '`') {
        if (pendingSpace && !/[(.]$/.test(output)) output += ' ';
        pendingSpace = false;
        quote = char;
        output += char;
        continue;
      }
      if (char === '-' && next === '-') {
        while (index < input.length && input[index] !== '\n') index += 1;
        pendingSpace = output.length > 0;
        continue;
      }
      if (char === '/' && next === '*') {
        index += 2;
        while (index < input.length && !(input[index] === '*' && input[index + 1] === '/')) index += 1;
        index += 1;
        pendingSpace = output.length > 0;
        continue;
      }
      if (/\s/.test(char)) {
        pendingSpace = output.length > 0;
        continue;
      }
      if (pendingSpace && !/^[),;.]/.test(char) && !/[(.]$/.test(output)) output += ' ';
      pendingSpace = false;
      output += char;
    }
    return textResult(output.trim(), 'Minified SQL', [
      { label: 'Original characters', value: String(input.length) },
      { label: 'Minified characters', value: String(output.trim().length) },
    ], 'Comments are removed and whitespace is collapsed. Quoted strings are preserved.', 'hatemypdf-query.sql');
  },

  async 'xml-validator'(ctx) {
    const input = s(ctx.values.xml);
    if (!input.trim()) throw new Error('Paste XML first.');
    const doc = new DOMParser().parseFromString(input, 'application/xml');
    const error = doc.querySelector('parsererror');
    if (error) {
      return textResult('XML is not well formed.\n\n' + (error.textContent || '').trim(), 'Invalid XML', [], 'Fix the parser error above, then run the check again.');
    }
    const root = doc.documentElement;
    const elements = doc.getElementsByTagName('*').length;
    let attributes = 0;
    for (const element of Array.from(doc.getElementsByTagName('*'))) attributes += element.attributes.length;
    return textResult([
      'XML is well formed.',
      '',
      'Root element: <' + root.nodeName + '>',
      'Elements: ' + elements,
      'Attributes: ' + attributes,
      'Text characters: ' + (root.textContent || '').length,
    ].join('\n'), 'Valid XML', [
      { label: 'Root', value: root.nodeName },
      { label: 'Elements', value: String(elements) },
      { label: 'Attributes', value: String(attributes) },
    ], 'This checks well-formedness, not a schema or DTD.');
  },

  async 'unicode-inspector'(ctx) {
    const input = s(ctx.values.text);
    if (!input) throw new Error('Enter text to inspect.');
    const chars = Array.from(input);
    const counts = new Map<string, number>();
    chars.forEach((char) => counts.set(char, (counts.get(char) || 0) + 1));
    const rows: (string | number)[][] = [];
    let index = 0;
    for (const [char, count] of counts) {
      if (index >= 200) break;
      const code = char.codePointAt(0) || 0;
      const utf8 = toHex(new TextEncoder().encode(char));
      const utf16 = Array.from({ length: char.length }, (_, position) => '0x' + char.charCodeAt(position).toString(16).toUpperCase().padStart(4, '0'));
      rows.push([
        char === ' ' ? 'Space' : char === '\n' ? 'Line feed' : char === '\t' ? 'Tab' : char,
        'U+' + code.toString(16).toUpperCase().padStart(4, '0'),
        code,
        utf8.match(/.{1,2}/g)?.join(' ') || '',
        utf16.join(' '),
        count,
      ]);
      index += 1;
    }
    return {
      kind: 'table', columns: ['Character', 'Code point', 'Decimal', 'UTF-8 bytes', 'UTF-16 units', 'Count'], rows,
      label: 'Character map',
      meta: [
        { label: 'Characters', value: String(chars.length) },
        { label: 'Unique', value: String(counts.size) },
        { label: 'Code points', value: String(new Set(chars.map((char) => char.codePointAt(0))).size) },
      ],
      note: counts.size > 200 ? 'Showing the first 200 unique characters.' : 'Whitespace and control characters are labelled.',
    };
  },

  async 'markdown-toc'(ctx) {
    const input = s(ctx.values.markdown);
    if (!input.trim()) throw new Error('Paste Markdown first.');
    const maxDepth = Math.round(n(ctx.values.maxDepth, 3));
    const ordered = b(ctx.values.ordered);
    const lines = input.split(/\r?\n/);
    const headings: { level: number; label: string; slug: string }[] = [];
    let inFence = false;
    for (const line of lines) {
      if (/^\s*(```|~~~)/.test(line)) {
        inFence = !inFence;
        continue;
      }
      if (inFence) continue;
      const match = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
      if (!match) continue;
      const level = match[1].length;
      if (level > maxDepth) continue;
      const label = match[2].replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_`~]/g, '').trim();
      if (!label) continue;
      const slug = label.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-') || 'section';
      headings.push({ level, label, slug });
    }
    if (!headings.length) throw new Error('No headings at or below H' + maxDepth + ' were found.');
    const used = new Map<string, number>();
    const output = headings.map((heading, index) => {
      const baseSlug = heading.slug;
      const count = used.get(baseSlug) || 0;
      used.set(baseSlug, count + 1);
      const slug = count ? baseSlug + '-' + count : baseSlug;
      const indent = '  '.repeat(Math.max(0, heading.level - headings[0].level));
      const marker = ordered ? index + 1 + '.' : '-';
      return indent + marker + ' [' + heading.label + '](#' + slug + ')';
    }).join('\n');
    return textResult(output, 'Table of contents', [
      { label: 'Headings', value: String(headings.length) },
      { label: 'Deepest level', value: 'H' + Math.max(...headings.map((heading) => heading.level)) },
    ], 'Fenced code blocks are ignored. Anchor slugs follow common Markdown heading rules.', 'hatemypdf-toc.md', 'text/markdown');
  },

  async 'html-to-markdown'(ctx) {
    const input = s(ctx.values.html);
    if (!input.trim()) throw new Error('Paste HTML first.');
    const decode = (value: string): string => {
      const area = document.createElement('textarea');
      area.innerHTML = value;
      return area.value;
    };
    const blocks: string[] = [];
    let html = input.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');
    html = html.replace(/<pre[^>]*>\s*<code[^>]*>([\s\S]*?)<\/code>\s*<\/pre>/gi, (_match, code) => {
      blocks.push('```\n' + decode(code).trim() + '\n```');
      return '\n\n@@BLOCK' + (blocks.length - 1) + '@@\n\n';
    });
    html = html
      .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_match, level, text) => '\n\n' + '#'.repeat(Number(level)) + ' ' + text.trim() + '\n\n')
      .replace(/<strong[^>]*>([\s\S]*?)<\/strong>|<b[^>]*>([\s\S]*?)<\/b>/gi, (_match, first, second) => '**' + (first || second) + '**')
      .replace(/<em[^>]*>([\s\S]*?)<\/em>|<i[^>]*>([\s\S]*?)<\/i>/gi, (_match, first, second) => '*' + (first || second) + '*')
      .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (_match, code) => '`' + code.trim() + '`')
      .replace(/<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_match, href, text) => '[' + text.trim() + '](' + href + ')')
      .replace(/<img[^>]*alt=["']([^"']*)["'][^>]*src=["']([^"']+)["'][^>]*>/gi, (_match, alt, src) => '![' + alt + '](' + src + ')')
      .replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_match, text) => '\n\n' + text.trim().split(/\n+/).map((line) => '> ' + line.trim()).join('\n') + '\n\n')
      .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_match, text) => '- ' + text.trim() + '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|section|article|ul|ol|table|tr)>/gi, '\n\n')
      .replace(/<hr\s*\/?>/gi, '\n\n---\n\n')
      .replace(/<[^>]+>/g, '');
    html = decode(html).replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    blocks.forEach((block, index) => {
      html = html.replace('@@BLOCK' + index + '@@', block);
    });
    return textResult(html, 'Markdown', [
      { label: 'Characters', value: String(html.length) },
      { label: 'Code blocks', value: String(blocks.length) },
    ], 'Common tags are converted. Complex layouts, tables and inline styles may need cleanup.', 'hatemypdf-import.md', 'text/markdown');
  },

  async 'type-scale'(ctx) {
    const base = Math.max(8, n(ctx.values.base, 16));
    const ratio = n(ctx.values.ratio, 1.25);
    const steps = Math.round(clamp(n(ctx.values.steps, 6), 1, 10));
    const names = ['base', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl', '7xl', '8xl', '9xl'];
    const lines: string[] = [];
    const css: string[] = [':root {'];
    for (let index = 0; index <= steps; index += 1) {
      const px = base * ratio ** index;
      const rem = px / 16;
      const name = names[Math.min(index, names.length - 1)];
      const remText = rem.toFixed(3).replace(/\.?0+$/, '');
      lines.push('--text-' + name + ': ' + px.toFixed(1) + 'px / ' + remText + 'rem');
      css.push('  --text-' + name + ': ' + remText + 'rem;');
    }
    css.push('}', '', '/* Example */', '.prose {', '  font-size: var(--text-base);', '  line-height: 1.6;', '}');
    return textResult(lines.join('\n') + '\n\nCSS\n' + css.join('\n'), 'Type scale', [
      { label: 'Base', value: base + 'px' },
      { label: 'Ratio', value: String(ratio) },
      { label: 'Steps', value: String(steps + 1) },
    ], 'Use one scale across headings, body copy and interface labels.', 'hatemypdf-type-scale.css', 'text/css');
  },

  async 'clamp-generator'(ctx) {
    const min = n(ctx.values.min, 16);
    const max = n(ctx.values.max, 24);
    const viewportMin = n(ctx.values.viewportMin, 480);
    const viewportMax = n(ctx.values.viewportMax, 1280);
    if (max <= min) throw new Error('Maximum size must be greater than minimum.');
    if (viewportMax <= viewportMin) throw new Error('The larger viewport must be greater than the smaller one.');
    const slope = ((max - min) / (viewportMax - viewportMin)) * 100;
    const intercept = min - (slope / 100) * viewportMin;
    const preferred = intercept.toFixed(4).replace(/\.?0+$/, '') + 'px + ' + slope.toFixed(4).replace(/\.?0+$/, '') + 'vw';
    const value = 'clamp(' + min + 'px, ' + preferred + ', ' + max + 'px)';
    return textResult(value, 'Fluid clamp', [
      { label: 'Minimum', value: min + 'px' },
      { label: 'Maximum', value: max + 'px' },
      { label: 'Preferred', value: preferred },
    ], 'CSS:\nfont-size: ' + value + ';\n\nThe value reaches each limit at the viewport boundaries, then stays there.', 'hatemypdf-clamp.css', 'text/css');
  },

  async 'text-shadow-generator'(ctx) {
    const x = n(ctx.values.x, 0);
    const y = n(ctx.values.y, 2);
    const blur = Math.max(0, n(ctx.values.blur, 8));
    const color = rgba(s(ctx.values.color, '#000000'), clamp(n(ctx.values.opacity, 35), 0, 100) / 100);
    const value = x + 'px ' + y + 'px ' + blur + 'px ' + color;
    return textResult(value, 'Text shadow', [
      { label: 'Offset', value: x + 'px / ' + y + 'px' },
      { label: 'Blur', value: blur + 'px' },
    ], 'CSS:\n.my-heading {\n  text-shadow: ' + value + ';\n}', 'hatemypdf-text-shadow.css', 'text/css');
  },

  async 'glassmorphism-generator'(ctx) {
    const blur = Math.max(0, n(ctx.values.blur, 16));
    const alpha = clamp(n(ctx.values.transparency, 12), 0, 60) / 100;
    const tint = s(ctx.values.tint, '#ffffff');
    const radius = Math.max(0, n(ctx.values.radius, 16));
    const css = [
      '.glass {',
      '  background: ' + rgba(tint, alpha) + ';',
      '  backdrop-filter: blur(' + blur + 'px) saturate(1.2);',
      '  -webkit-backdrop-filter: blur(' + blur + 'px) saturate(1.2);',
      '  border: 1px solid rgba(255, 255, 255, 0.18);',
      '  border-radius: ' + radius + 'px;',
      '  box-shadow: 0 16px 48px rgba(0, 0, 0, 0.22);',
      '}',
    ].join('\n');
    return textResult(css, 'Glass CSS', [
      { label: 'Blur', value: blur + 'px' },
      { label: 'Tint', value: Math.round(alpha * 100) + '%' },
    ], 'Use a real background behind the panel; the effect depends on backdrop-filter support.', 'hatemypdf-glass.css', 'text/css');
  },

  async 'css-pattern-generator'(ctx) {
    const size = Math.max(4, n(ctx.values.size, 20));
    const color = s(ctx.values.color, '#22c55e');
    const background = s(ctx.values.background, '#111214');
    const pattern = s(ctx.values.pattern, 'dots');
    let image = '';
    if (pattern === 'grid') {
      image = 'linear-gradient(' + color + ' 1px, transparent 1px), linear-gradient(90deg, ' + color + ' 1px, transparent 1px)';
    } else if (pattern === 'stripes') {
      image = 'repeating-linear-gradient(45deg, ' + color + ' 0 2px, transparent 2px ' + size + 'px)';
    } else if (pattern === 'checker') {
      image = 'conic-gradient(' + color + ' 25%, transparent 0 50%, ' + color + ' 0 75%, transparent 0)';
    } else {
      image = 'radial-gradient(' + color + ' ' + Math.max(1, size * 0.12) + 'px, transparent ' + Math.max(1, size * 0.12) + 'px)';
    }
    const css = [
      '.pattern {',
      '  background-color: ' + background + ';',
      '  background-image: ' + image + ';',
      '  background-size: ' + size + 'px ' + size + 'px;',
      '}',
    ].join('\n');
    return textResult(css, 'CSS pattern', [
      { label: 'Pattern', value: pattern },
      { label: 'Tile', value: size + 'px' },
    ], 'Adjust the two colors and tile size to match the surface.', 'hatemypdf-pattern.css', 'text/css');
  },

  async 'cagr-calculator'(ctx) {
    const start = n(ctx.values.start);
    const end = n(ctx.values.end);
    const years = n(ctx.values.years);
    if (start <= 0 || years <= 0) throw new Error('Use a positive starting value and a positive number of years.');
    const cagr = (end / start) ** (1 / years) - 1;
    return textResult([
      'CAGR: ' + percentile(cagr),
      'Starting value: ' + money(start),
      'Ending value: ' + money(end),
      'Total growth: ' + percentile(end / start - 1),
      'Years: ' + years,
    ].join('\n'), 'Compound annual growth', [
      { label: 'CAGR', value: percentile(cagr) },
      { label: 'Total growth', value: percentile(end / start - 1) },
      { label: 'Multiple', value: (end / start).toFixed(2) + 'x' },
    ], 'Ending values below zero cannot be expressed as a meaningful CAGR.');
  },

  async 'roi-calculator'(ctx) {
    const cost = n(ctx.values.cost);
    const value = n(ctx.values.value);
    if (cost <= 0) throw new Error('Investment cost must be greater than zero.');
    const profit = value - cost;
    const roi = profit / cost;
    return textResult([
      'ROI: ' + percentile(roi),
      'Net profit: ' + money(profit),
      'Investment: ' + money(cost),
      'Final value: ' + money(value),
    ].join('\n'), 'Return on investment', [
      { label: 'ROI', value: percentile(roi) },
      { label: 'Net profit', value: money(profit) },
      { label: 'Multiple', value: (value / cost).toFixed(2) + 'x' },
    ]);
  },

  async 'markup-calculator'(ctx) {
    const cost = n(ctx.values.cost);
    const price = n(ctx.values.price);
    if (cost < 0 || price <= 0) throw new Error('Use a non-negative cost and a positive selling price.');
    const profit = price - cost;
    const markup = cost > 0 ? profit / cost : 0;
    const margin = profit / price;
    return textResult([
      'Markup: ' + percentile(markup),
      'Gross margin: ' + percentile(margin),
      'Profit per sale: ' + money(profit),
      'Selling price: ' + money(price),
    ].join('\n'), 'Markup and margin', [
      { label: 'Markup', value: percentile(markup) },
      { label: 'Margin', value: percentile(margin) },
      { label: 'Profit', value: money(profit) },
    ]);
  },

  async 'break-even-calculator'(ctx) {
    const fixed = n(ctx.values.fixed);
    const price = n(ctx.values.price);
    const variable = n(ctx.values.variable);
    const contribution = price - variable;
    if (contribution <= 0) throw new Error('Price must be higher than variable cost to reach break-even.');
    const units = fixed / contribution;
    return textResult([
      'Break-even units: ' + Math.ceil(units).toLocaleString('en-US'),
      'Contribution per unit: ' + money(contribution),
      'Break-even revenue: ' + money(units * price),
      'Fixed costs: ' + money(fixed),
    ].join('\n'), 'Break-even point', [
      { label: 'Units', value: Math.ceil(units).toLocaleString('en-US') },
      { label: 'Revenue', value: money(units * price) },
      { label: 'Contribution', value: money(contribution) },
    ], 'Units are rounded up because a fraction of a sale does not cover the fixed cost.');
  },

  async 'mortgage-calculator'(ctx) {
    const principal = n(ctx.values.principal);
    const annual = n(ctx.values.rate);
    const years = n(ctx.values.years);
    if (principal <= 0 || years <= 0) throw new Error('Use a positive loan amount and term.');
    const monthlyRate = annual / 100 / 12;
    const payments = years * 12;
    const payment = monthlyRate === 0 ? principal / payments : principal * monthlyRate * (1 + monthlyRate) ** payments / ((1 + monthlyRate) ** payments - 1);
    const total = payment * payments;
    return textResult([
      'Monthly payment: ' + money(payment),
      'Total repayment: ' + money(total),
      'Total interest: ' + money(total - principal),
      'Payments: ' + payments,
    ].join('\n'), 'Mortgage estimate', [
      { label: 'Monthly', value: money(payment) },
      { label: 'Interest', value: money(total - principal) },
      { label: 'Total', value: money(total) },
    ], 'Principal and interest only. Taxes, insurance and fees are not included.');
  },

  async 'inflation-calculator'(ctx) {
    const amount = n(ctx.values.amount);
    const rate = n(ctx.values.rate) / 100;
    const years = n(ctx.values.years);
    if (amount < 0 || years < 0) throw new Error('Use a non-negative amount and number of years.');
    const future = amount * (1 + rate) ** years;
    const purchasing = amount / (1 + rate) ** years;
    return textResult([
      'Future cost of the same goods: ' + money(future),
      'Purchasing power of the amount in ' + years + ' years: ' + money(purchasing),
      'Cumulative inflation: ' + percentile(future / amount - 1),
    ].join('\n'), 'Inflation projection', [
      { label: 'Future cost', value: money(future) },
      { label: 'Today\'s value', value: money(purchasing) },
      { label: 'Inflation', value: percentile(future / amount - 1) },
    ], 'Assumes a constant annual rate. Real inflation varies from year to year.');
  },

  async 'random-string-generator'(ctx) {
    const length = Math.round(clamp(n(ctx.values.length, 32), 8, 128));
    const alphabets: Record<string, string> = {
      alphanumeric: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789',
      letters: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz',
      lower: 'abcdefghijklmnopqrstuvwxyz',
      upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
      symbols: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*()-_=+[]{};:,.?',
    };
    const alphabet = alphabets[s(ctx.values.alphabet, 'alphanumeric')] || alphabets.alphanumeric;
    let output = '';
    for (let index = 0; index < length; index += 1) output += alphabet[randomInt(alphabet.length)];
    return textResult(output, 'Random string', [
      { label: 'Length', value: String(length) },
      { label: 'Characters', value: String(alphabet.length) },
    ], 'Generated with crypto.getRandomValues. Treat the result as a secret.');
  },

  async 'random-hex-generator'(ctx) {
    const bytes = Math.round(clamp(n(ctx.values.bytes, 16), 1, 128));
    const output = toHex(randomBytes(bytes));
    return textResult(output, 'Random hex', [
      { label: 'Bytes', value: String(bytes) },
      { label: 'Hex characters', value: String(output.length) },
    ], 'Generated with the Web Crypto API.');
  },

  async 'random-base64-generator'(ctx) {
    const bytes = Math.round(clamp(n(ctx.values.bytes, 24), 1, 128));
    const output = toBase64(randomBytes(bytes));
    return textResult(output, 'Random Base64', [
      { label: 'Bytes', value: String(bytes) },
      { label: 'Base64 characters', value: String(output.length) },
    ], 'Standard Base64 with padding. Generated with the Web Crypto API.');
  },

  async 'pin-generator'(ctx) {
    const length = Math.round(clamp(n(ctx.values.length, 6), 4, 12));
    let output = '';
    for (let index = 0; index < length; index += 1) output += String(randomInt(10));
    return textResult(output, 'Random PIN', [{ label: 'Digits', value: String(length) }], 'Generated with the Web Crypto API. Do not reuse it across accounts.');
  },

  async 'encrypt-file'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose a file to encrypt.');
    const password = s(ctx.values.password);
    if (password.length < 8) throw new Error('Use a password with at least 8 characters.');
    ctx.progress('Deriving a key from the password');
    const salt = randomBytes(16);
    const iv = randomBytes(12);
    const key = await deriveFileKey(password, salt);
    ctx.progress('Encrypting ' + formatBytes(file.size));
    const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, await file.arrayBuffer()));
    const output = new Uint8Array(FILE_MAGIC.length + salt.length + iv.length + cipher.length);
    output.set(FILE_MAGIC, 0);
    output.set(salt, FILE_MAGIC.length);
    output.set(iv, FILE_MAGIC.length + salt.length);
    output.set(cipher, FILE_MAGIC.length + salt.length + iv.length);
    const blob = new Blob([output], { type: 'application/octet-stream' });
    return {
      kind: 'file', blob, name: file.name + '.hmpdf', mime: 'application/octet-stream', preview: 'none',
      label: 'Encrypted file',
      meta: [
        { label: 'Original size', value: formatBytes(file.size) },
        { label: 'Encrypted size', value: formatBytes(blob.size) },
        { label: 'Cipher', value: 'AES-256-GCM' },
      ],
      note: 'Keep the password safe. Without it the file cannot be recovered, and there is no server copy.',
    };
  },

  async 'decrypt-file'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an encrypted file.');
    const password = s(ctx.values.password);
    if (!password) throw new Error('Enter the password used to encrypt this file.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.length < FILE_MAGIC.length + 28) throw new Error('This file is too small to be a HateMyPDF encrypted file.');
    for (let index = 0; index < FILE_MAGIC.length; index += 1) {
      if (bytes[index] !== FILE_MAGIC[index]) throw new Error('This file was not encrypted by HateMyPDF, or its header is damaged.');
    }
    const salt = bytes.slice(FILE_MAGIC.length, FILE_MAGIC.length + 16);
    const iv = bytes.slice(FILE_MAGIC.length + 16, FILE_MAGIC.length + 28);
    const cipher = bytes.slice(FILE_MAGIC.length + 28);
    ctx.progress('Deriving a key from the password');
    try {
      const key = await deriveFileKey(password, salt);
      ctx.progress('Decrypting ' + formatBytes(cipher.length));
      const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher));
      const name = file.name.endsWith('.hmpdf') ? file.name.slice(0, -6) : 'decrypted-' + file.name;
      const blob = new Blob([plain], { type: 'application/octet-stream' });
      return {
        kind: 'file', blob, name, mime: 'application/octet-stream', preview: 'none',
        label: 'Decrypted file',
        meta: [
          { label: 'Encrypted size', value: formatBytes(file.size) },
          { label: 'Original size', value: formatBytes(blob.size) },
          { label: 'Cipher', value: 'AES-256-GCM' },
        ],
      };
    } catch {
      throw new Error('The password is wrong, or the encrypted file is damaged.');
    }
  },

  async 'duration-calculator'(ctx) {
    const parseTime = (value: string): number => {
      const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(value.trim());
      if (!match) throw new Error('Use a time such as 09:00 or 17:30.');
      let hour = Number(match[1]);
      const minute = Number(match[2]);
      const second = Number(match[3] || 0);
      const meridiem = (match[4] || '').toLowerCase();
      if (minute > 59 || second > 59 || hour > 23) throw new Error('That time is outside a 24-hour clock.');
      if (meridiem) {
        if (hour < 1 || hour > 12) throw new Error('A 12-hour time must be between 1 and 12.');
        if (meridiem === 'pm' && hour !== 12) hour += 12;
        if (meridiem === 'am' && hour === 12) hour = 0;
      }
      return hour * 3600 + minute * 60 + second;
    };
    const start = parseTime(s(ctx.values.start));
    let end = parseTime(s(ctx.values.end));
    if (end <= start) end += 24 * 3600;
    const breakSeconds = Math.max(0, n(ctx.values.breakMinutes, 0)) * 60;
    const totalSeconds = Math.max(0, end - start - breakSeconds);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    return textResult([
      'Duration: ' + hours + 'h ' + minutes + 'm',
      'Decimal hours: ' + (totalSeconds / 3600).toFixed(2),
      'Total minutes: ' + Math.round(totalSeconds / 60),
      end > 24 * 3600 ? 'The end time falls on the next day.' : '',
    ].filter(Boolean).join('\n'), 'Duration', [
      { label: 'Hours', value: String(hours) },
      { label: 'Minutes', value: String(minutes) },
      { label: 'Break', value: n(ctx.values.breakMinutes, 0) + ' min' },
    ], 'An end time earlier than the start time is treated as the next day.');
  },

  async 'wifi-qr'(ctx) {
    const ssid = s(ctx.values.ssid).trim();
    if (!ssid) throw new Error('Enter the network name.');
    const password = s(ctx.values.password);
    const security = s(ctx.values.security, 'WPA');
    if (security !== 'nopass' && !password) throw new Error('Enter the Wi-Fi password, or choose an open network.');
    const escape = (value: string): string => value.replace(/([\\;,:"])/g, '\\$1');
    const payload = 'WIFI:T:' + security + ';S:' + escape(ssid) + ';' + (security === 'nopass' ? '' : 'P:' + escape(password) + ';') + (b(ctx.values.hidden) ? 'H:true;' : '') + ';';
    return qrResult(payload, 'hatemypdf-wifi-qr.svg');
  },

  async 'vcard-qr'(ctx) {
    const name = s(ctx.values.name).trim();
    if (!name) throw new Error('Enter a name for the contact.');
    const escape = (value: string): string => value.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([;,])/g, '\\$1');
    const lines = ['BEGIN:VCARD', 'VERSION:3.0', 'FN:' + escape(name)];
    if (s(ctx.values.org).trim()) lines.push('ORG:' + escape(s(ctx.values.org).trim()));
    if (s(ctx.values.phone).trim()) lines.push('TEL:' + escape(s(ctx.values.phone).trim()));
    if (s(ctx.values.email).trim()) lines.push('EMAIL:' + escape(s(ctx.values.email).trim()));
    if (s(ctx.values.website).trim()) lines.push('URL:' + escape(s(ctx.values.website).trim()));
    lines.push('END:VCARD');
    return qrResult(lines.join('\n'), 'hatemypdf-contact-qr.svg');
  },

  'invoice-generator': (ctx) => createInvoice(ctx),
};