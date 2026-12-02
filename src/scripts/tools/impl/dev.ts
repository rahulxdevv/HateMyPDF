/* Developer utilities: encoders, hashes, parsers and generators. */
import type { Metric, RunContext, RunResult } from '../../../lib/tools/types';
import { escapeHtml, formatBytes, outputName } from '../util';
import { devPresetRunners } from './dev-generated';
import { devExtraRunners } from './dev-extra';

const s = (value: unknown, fallback = ''): string => (value === undefined || value === null ? fallback : String(value));
const n = (value: unknown, fallback = 0): number => {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  return Number.isFinite(parsed) ? parsed : fallback;
};
const b = (value: unknown, fallback = false): boolean => (typeof value === 'boolean' ? value : value === 'true' ? true : value === 'false' ? false : fallback);

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytesToHex(bytes: Uint8Array, separator = ''): string {
  return Array.from(bytes).map((byte) => byte.toString(16).padStart(2, '0')).join(separator);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function base64ToBytes(input: string): Uint8Array {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/=]/g, '');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function base64url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64urlDecode(value: string): string {
  return decoder.decode(base64ToBytes(value));
}

function md5(bytes: Uint8Array): Uint8Array {
  const shifts = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
  const table = new Uint32Array(64);
  for (let i = 0; i < 64; i += 1) table[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296);
  const length = bytes.length;
  const padded = new Uint8Array((((length + 8) >> 6) + 1) * 64);
  padded.set(bytes);
  padded[length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, length * 8 >>> 0, true);
  view.setUint32(padded.length - 4, Math.floor((length * 8) / 4294967296), true);
  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;
  const rotate = (value: number, amount: number) => (value << amount) | (value >>> (32 - amount));
  for (let offset = 0; offset < padded.length; offset += 64) {
    const words = new Uint32Array(16);
    for (let i = 0; i < 16; i += 1) words[i] = view.getUint32(offset + i * 4, true);
    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;
    for (let i = 0; i < 64; i += 1) {
      let f: number;
      let g: number;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) % 16;
      }
      const temp = d;
      d = c;
      c = b;
      b = (b + rotate((a + f + table[i] + words[g]) | 0, shifts[i])) | 0;
      a = temp;
    }
    a0 = (a0 + a) | 0;
    b0 = (b0 + b) | 0;
    c0 = (c0 + c) | 0;
    d0 = (d0 + d) | 0;
  }
  const output = new Uint8Array(16);
  const outView = new DataView(output.buffer);
  outView.setUint32(0, a0, true);
  outView.setUint32(4, b0, true);
  outView.setUint32(8, c0, true);
  outView.setUint32(12, d0, true);
  return output;
}

async function digest(algo: string, data: Uint8Array): Promise<Uint8Array> {
  if (algo === 'MD5') return md5(data);
  return new Uint8Array(await crypto.subtle.digest(algo, data as unknown as BufferSource));
}

function pem(label: string, bytes: Uint8Array): string {
  const base64 = bytesToBase64(bytes).replace(/(.{64})/g, '$1\n').replace(/\n$/, '');
  return '-----BEGIN ' + label + '-----\n' + base64 + '\n-----END ' + label + '-----';
}

const CODE_LANGUAGE: Record<string, string> = { js: 'javascript', json: 'json', html: 'html', css: 'css', sql: 'sql', xml: 'xml', text: 'text' };

function codeResult(text: string, label: string, language: string, downloadName: string, meta: Metric[] = [], note?: string): RunResult {
  return { kind: 'text', text, label, language: CODE_LANGUAGE[language] || language, downloadName, mime: 'text/plain', meta, note };
}

function table(rows: (string | number)[][], columns: string[], label: string, meta: Metric[] = [], note?: string, downloadName?: string): RunResult {
  return { kind: 'table', columns, rows, label, meta, note, downloadName };
}

function htmlDocument(title: string, body: string): string {
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' + escapeHtml(title) + '</title><style>' +
    ':root{color-scheme:light}*{box-sizing:border-box}body{margin:0;background:#f4f5f4;color:#0E0F10;font:15px/1.65 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}' +
    'main{max-width:780px;margin:0 auto;padding:28px 20px}h1{font-size:1.5rem;margin:0 0 18px}h2{font-size:1rem;margin:22px 0 8px;color:#0d6e38}' +
    'pre{background:#0E0F10;color:#e8f5ec;padding:14px 16px;border-radius:8px;overflow:auto;font:13px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace}' +
    'table{width:100%;border-collapse:collapse;margin:12px 0;font-size:14px}th,td{text-align:left;padding:8px 10px;border-bottom:1px solid #e2e4e2;vertical-align:top}th{color:#4b5563;font-weight:600}' +
    '.warn{background:#f0fdf4;border-left:3px solid #22c55e;padding:10px 14px;margin:14px 0;color:#14532d}mark{background:#bbf7d0;color:#052e16;border-radius:2px}' +
    '@media(max-width:600px){main{padding:18px 14px}}</style></head><body><main>' + body + '</main></body></html>';
}

function randomBase32(length = 32): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((byte) => alphabet[byte % 32]).join('');
}

function base32Decode(input: string): Uint8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  const bytes: number[] = [];
  let value = 0;
  let bits = 0;
  for (const char of clean) {
    const index = alphabet.indexOf(char);
    if (index === -1) continue;
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(bytes);
}

function decodeEntities(value: string): string {
  if (typeof document === 'undefined') return value.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  const textarea = document.createElement('textarea');
  textarea.innerHTML = value;
  return textarea.value;
}

function encodeEntities(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/[^\x00-\x7F]/g, (char) => '&#' + char.codePointAt(0) + ';');
}

function sorted(value: unknown, direction: string): unknown {
  if (Array.isArray(value)) return value.map((item) => sorted(item, direction));
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort((a, b) => direction === 'desc' ? b[0].localeCompare(a[0]) : a[0].localeCompare(b[0]));
    return Object.fromEntries(entries.map(([key, child]) => [key, sorted(child, direction)]));
  }
  return value;
}

function jsonError(error: Error, text: string): string {
  const message = error.message;
  const position = /position (\d+)/.exec(message)?.[1];
  if (!position) return message;
  const index = Number(position);
  const before = text.slice(0, index);
  const line = before.split('\n').length;
  const column = index - before.lastIndexOf('\n');
  return message + ' (line ' + line + ', column ' + column + ')';
}

function typescriptFrom(value: unknown, name: string, interfaces: string[], exported: boolean): string {
  const pascal = (input: string): string => {
    const clean = input.replace(/[^A-Za-z0-9]+/g, ' ').trim().split(/\s+/).map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join('');
    return clean || 'Value';
  };
  const rootName = pascal(name);
  const declared = new Set<string>(interfaces.map((item) => item.split('\n')[0]));
  const infer = (item: unknown, hint: string): string => {
    if (item === null) return 'null';
    if (Array.isArray(item)) {
      if (!item.length) return 'unknown[]';
      return Array.from(new Set(item.map((child) => infer(child, hint)))).join(' | ') + '[]';
    }
    if (typeof item === 'object') {
      const interfaceName = pascal(hint);
      const body = Object.entries(item as Record<string, unknown>).map(([key, child]) => {
        const safeKey = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) ? key : JSON.stringify(key);
        return '  ' + safeKey + ': ' + infer(child, key) + ';';
      }).join('\n');
      const declaration = (exported ? 'export ' : '') + 'interface ' + interfaceName + ' {\n' + body + '\n}';
      const existingIndex = interfaces.findIndex((entry) => entry.startsWith(declaration.split('\n')[0]));
      if (existingIndex >= 0) interfaces.splice(existingIndex, 1, declaration);
      else interfaces.push(declaration);
      return interfaceName;
    }
    if (typeof item === 'string') return 'string';
    if (typeof item === 'number') return 'number';
    if (typeof item === 'boolean') return 'boolean';
    return 'unknown';
  };
  const rootType = infer(value, rootName);
  if (interfaces.length && interfaces[0].includes('interface ' + rootName + ' ')) return interfaces.join('\n\n');
  return (exported ? 'export type ' : 'type ') + rootName + ' = ' + rootType + ';\n\n' + interfaces.join('\n\n');
}

function flattenJsonDiff(left: unknown, right: unknown, path: string, out: string[]): void {
  if (typeof left !== typeof right || Array.isArray(left) !== Array.isArray(right)) {
    out.push('- ' + path + ': ' + JSON.stringify(left));
    out.push('+ ' + path + ': ' + JSON.stringify(right));
    return;
  }
  if (left && typeof left === 'object' && right && typeof right === 'object') {
    const leftObject = left as Record<string, unknown>;
    const rightObject = right as Record<string, unknown>;
    for (const key of Object.keys(leftObject)) {
      if (!(key in rightObject)) out.push('- ' + (path ? path + '.' : '') + key + ': ' + JSON.stringify(leftObject[key]));
      else flattenJsonDiff(leftObject[key], rightObject[key], path ? path + '.' + key : key, out);
    }
    for (const key of Object.keys(rightObject)) if (!(key in leftObject)) out.push('+ ' + (path ? path + '.' : '') + key + ': ' + JSON.stringify(rightObject[key]));
    return;
  }
  if (JSON.stringify(left) !== JSON.stringify(right)) {
    out.push('- ' + path + ': ' + JSON.stringify(left));
    out.push('+ ' + path + ': ' + JSON.stringify(right));
  }
}

function shellTokens(input: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote = '';
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (quote) {
      if (char === quote) quote = '';
      else if (char === '\\' && quote === '"' && i + 1 < input.length) current += input[++i];
      else current += char;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (/\s/.test(char)) {
      if (current) {
        tokens.push(current);
        current = '';
      }
    } else if (char === '\\' && input[i + 1] === '\n') {
      i += 1;
    } else {
      current += char;
    }
  }
  if (current) tokens.push(current);
  return tokens;
}

function toCurlRequest(input: string) {
  const tokens = shellTokens(input).filter((token) => token !== 'curl');
  let method = 'GET';
  let url = '';
  const headers: [string, string][] = [];
  const data: string[] = [];
  const forms: string[] = [];
  let user = '';
  let cookie = '';
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    const next = () => tokens[++i] || '';
    if (token === '-X' || token === '--request') method = next().toUpperCase();
    else if (token === '-H' || token === '--header') {
      const header = next();
      const index = header.indexOf(':');
      if (index > 0) headers.push([header.slice(0, index).trim(), header.slice(index + 1).trim()]);
    } else if (token === '-d' || token === '--data' || token === '--data-raw' || token === '--data-binary' || token === '--data-urlencode') data.push(next());
    else if (token === '-F' || token === '--form') forms.push(next());
    else if (token === '-u' || token === '--user') user = next();
    else if (token === '-b' || token === '--cookie') cookie = next();
    else if (token === '-A' || token === '--user-agent') headers.push(['User-Agent', next()]);
    else if (token === '--url') url = next();
    else if (token === '-I' || token === '--head') method = 'HEAD';
    else if (!token.startsWith('-') && !url) url = token;
    else if (token === '-L' || token === '--location' || token === '-s' || token === '--silent' || token === '-k' || token === '--insecure' || token === '--compressed') continue;
    else if (token.startsWith('-')) {
      if (!token.includes('=') && tokens[i + 1] && !tokens[i + 1].startsWith('-')) i += 1;
    }
  }
  if (!url) throw new Error('No URL was found in that cURL command.');
  if (data.length && method === 'GET') method = 'POST';
  return { method, url, headers, body: data.join('&'), forms, user, cookie };
}

function formatSql(input: string, upper: boolean): string {
  const majors = ['SELECT', 'FROM', 'WHERE', 'GROUP BY', 'ORDER BY', 'HAVING', 'LIMIT', 'OFFSET', 'INNER JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'FULL JOIN', 'CROSS JOIN', 'JOIN', 'UNION ALL', 'UNION', 'INSERT INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE FROM', 'RETURNING'];
  let sql = input.replace(/\s+/g, ' ').trim();
  for (const keyword of majors) {
    const pattern = new RegExp('\\b' + keyword.replace(/ /g, '\\s+') + '\\b', 'gi');
    sql = sql.replace(pattern, (match, offset) => (offset === 0 ? match.toUpperCase() : '\n' + match.toUpperCase()));
  }
  sql = sql.replace(/\b(AND|OR)\b/gi, (match) => '\n  ' + match.toUpperCase());
  sql = sql.replace(/,\s*/g, ',\n  ');
  return upper ? sql : sql.replace(/\b(SELECT|FROM|WHERE|GROUP BY|ORDER BY|HAVING|LIMIT|OFFSET|JOIN|INNER JOIN|LEFT JOIN|RIGHT JOIN|UNION ALL|UNION|INSERT INTO|VALUES|UPDATE|SET|DELETE FROM|RETURNING|AND|OR)\b/g, (match) => match.toLowerCase());
}

function minifySql(input: string): string {
  return input.replace(/--[^\n]*/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\s+/g, ' ').replace(/\s*([(),;=<>+\-*/])\s*/g, '$1').trim();
}

function beautifyJs(input: string, indentUnit: string): string {
  let output = '';
  let depth = 0;
  let quote = '';
  let escaped = false;
  let lineStart = true;
  const write = (value: string) => {
    output += value;
    lineStart = false;
  };
  const newline = () => {
    output = output.replace(/[ \t]+$/, '');
    output += '\n' + indentUnit.repeat(Math.max(0, depth));
    lineStart = true;
  };
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (quote) {
      write(char);
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char;
      write(char);
      continue;
    }
    if (char === '/' && input[i + 1] === '/') {
      const end = input.indexOf('\n', i);
      const stop = end === -1 ? input.length : end;
      write(input.slice(i, stop));
      i = stop - 1;
      newline();
      continue;
    }
    if (char === '/' && input[i + 1] === '*') {
      const end = input.indexOf('*/', i + 2);
      const stop = end === -1 ? input.length : end + 2;
      write(input.slice(i, stop));
      i = stop - 1;
      newline();
      continue;
    }
    if (/\s/.test(char)) {
      if (!/\s/.test(output.slice(-1))) write(' ');
      continue;
    }
    if (char === '{') {
      write(' {');
      depth += 1;
      newline();
      continue;
    }
    if (char === '}') {
      depth = Math.max(0, depth - 1);
      if (!lineStart) newline();
      write('}');
      const next = input.slice(i + 1).trimStart()[0];
      if (next && next !== ';' && next !== ',' && next !== ')' && next !== '}' && next !== ']' && next !== '.') newline();
      continue;
    }
    if (char === ';') {
      write(';');
      newline();
      continue;
    }
    if (char === ',' && depth === 0) {
      write(',');
      newline();
      continue;
    }
    if (char === ' ' && lineStart) continue;
    write(char);
  }
  return output.split('\n').map((line) => line.trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

function formatXml(input: string, minify: boolean): string {
  if (minify) return input.replace(/>\s+</g, '><').replace(/\s{2,}/g, ' ').trim();
  if (typeof DOMParser === 'undefined') return input;
  const doc = new DOMParser().parseFromString(input, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('That XML is not valid. Check for unclosed tags or stray characters.');
  const pad = (depth: number) => '  '.repeat(depth);
  const serialize = (node: Node, depth: number): string => {
    if (node.nodeType === Node.TEXT_NODE) {
      const value = (node.nodeValue || '').trim();
      return value ? pad(depth) + escapeHtml(value) : '';
    }
    if (node.nodeType === Node.COMMENT_NODE) return pad(depth) + '<!--' + (node.nodeValue || '') + '-->';
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const element = node as Element;
    const attributes = Array.from(element.attributes).map((attribute) => ' ' + attribute.name + '="' + attribute.value.replace(/"/g, '&quot;') + '"').join('');
    const children = Array.from(element.childNodes).filter((child) => child.nodeType !== Node.TEXT_NODE || (child.nodeValue || '').trim());
    if (!children.length) {
      const text = (element.textContent || '').trim();
      return pad(depth) + '<' + element.tagName + attributes + '>' + (text ? escapeHtml(text) : '') + '</' + element.tagName + '>';
    }
    const inner = children.map((child) => serialize(child, depth + 1)).filter(Boolean).join('\n');
    return pad(depth) + '<' + element.tagName + attributes + '>\n' + inner + '\n' + pad(depth) + '</' + element.tagName + '>';
  };
  const declaration = /^\s*<\?xml[^>]*\?>/.exec(input)?.[0] || '';
  return (declaration ? declaration + '\n' : '') + serialize(doc.documentElement, 0);
}

const STATUS: Record<number, [string, string]> = {
  100: ['Continue', 'The server received the request headers and the client should proceed.'],
  101: ['Switching Protocols', 'The server is switching protocols as requested by the client.'],
  200: ['OK', 'The request succeeded and the response contains the result.'],
  201: ['Created', 'A new resource was created as a result of the request.'],
  202: ['Accepted', 'The request was accepted for processing but is not complete.'],
  204: ['No Content', 'The request succeeded with no response body.'],
  206: ['Partial Content', 'Only part of the resource is being returned, usually for range requests.'],
  301: ['Moved Permanently', 'The resource has permanently moved to a new URL.'],
  302: ['Found', 'The resource is temporarily available at a different URL.'],
  304: ['Not Modified', 'The cached copy is still valid and no body is needed.'],
  307: ['Temporary Redirect', 'Repeat the request at a new URL without changing the method.'],
  308: ['Permanent Redirect', 'Repeat the request at a new URL permanently, keeping the method.'],
  400: ['Bad Request', 'The server cannot process the request because of malformed input.'],
  401: ['Unauthorized', 'Authentication is required or the credentials are invalid.'],
  403: ['Forbidden', 'The server understands the request but refuses to authorise it.'],
  404: ['Not Found', 'No resource matches the requested URL.'],
  405: ['Method Not Allowed', 'The route exists but does not accept this HTTP method.'],
  408: ['Request Timeout', 'The server timed out waiting for the request.'],
  409: ['Conflict', 'The request conflicts with the current state of the resource.'],
  410: ['Gone', 'The resource existed before but has been permanently removed.'],
  413: ['Payload Too Large', 'The request body is larger than the server allows.'],
  415: ['Unsupported Media Type', 'The request format is not supported by the endpoint.'],
  418: ['I Am a Teapot', 'An April Fools status kept in the HTTP standard for fun.'],
  422: ['Unprocessable Entity', 'The request is valid but cannot be processed as submitted.'],
  429: ['Too Many Requests', 'The client has hit a rate limit and should retry later.'],
  500: ['Internal Server Error', 'The server hit an unexpected condition while handling the request.'],
  501: ['Not Implemented', 'The server does not support the functionality required.'],
  502: ['Bad Gateway', 'A gateway received an invalid response from an upstream server.'],
  503: ['Service Unavailable', 'The server is overloaded or down for maintenance.'],
  504: ['Gateway Timeout', 'A gateway did not receive a timely response from upstream.'],
  505: ['HTTP Version Not Supported', 'The server does not support the HTTP version used.'],
};

const MIME: Record<string, string> = {
  html: 'text/html', htm: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', xml: 'application/xml',
  txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', tsv: 'text/tab-separated-values', pdf: 'application/pdf', zip: 'application/zip',
  gz: 'application/gzip', tar: 'application/x-tar', '7z': 'application/x-7z-compressed', rar: 'application/vnd.rar',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml',
  ico: 'image/x-icon', bmp: 'image/bmp', tif: 'image/tiff', tiff: 'image/tiff', heic: 'image/heic', heif: 'image/heif',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', m4a: 'audio/mp4', flac: 'audio/flac', aac: 'audio/aac', opus: 'audio/opus',
  mp4: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', mov: 'video/quicktime', avi: 'video/x-msvideo', mkv: 'video/x-matroska',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  wasm: 'application/wasm', rtf: 'application/rtf', epub: 'application/epub+zip',
};

const GITIGNORE: Record<string, string> = {
  node: '# Node\nnode_modules/\ndist/\nbuild/\n.env\n.env.*\n!.env.example\n*.log\n.npm\n.pnpm-store/\ncoverage/',
  python: '# Python\n__pycache__/\n*.py[cod]\n*.egg-info/\n.venv/\nvenv/\n.pytest_cache/\n.mypy_cache/\n.ruff_cache/\n',
  java: '# Java\n*.class\nbuild/\n.gradle/\ntarget/\n*.jar\n*.war',
  macos: '# macOS\n.DS_Store\n.AppleDouble\n.LSOverride\nIcon?\n._*',
  windows: '# Windows\nThumbs.db\nThumbs.db:encryptable\nehthumbs.db\n*.stackdump\nDesktop.ini',
  jetbrains: '# JetBrains\n.idea/\n*.iml\n*.iws\nout/\n.idea_modules/',
};

function parseCronField(token: string, min: number, max: number, names?: Record<string, number>): Set<number> {
  const values = new Set<number>();
  const normalise = (value: string): number => {
    if (names && value.toUpperCase() in names) return names[value.toUpperCase()];
    return Number(value);
  };
  for (const part of token.split(',')) {
    const [range, stepText] = part.split('/');
    const step = stepText ? Number(stepText) : 1;
    if (!step || step < 1) throw new Error('Cron steps must be at least 1.');
    if (range === '*') {
      for (let value = min; value <= max; value += step) values.add(value);
      continue;
    }
    const [startText, endText] = range.split('-');
    const start = normalise(startText);
    const end = endText ? normalise(endText) : start;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < min || end > max || start > end) throw new Error('Cron value out of range: ' + part);
    for (let value = start; value <= end; value += step) values.add(value);
  }
  return values;
}

function nextCronRuns(expression: string, count: number): Date[] {
  const fields = expression.trim().split(/\s+/);
  if (fields.length !== 5) throw new Error('Use five cron fields: minute hour day-of-month month day-of-week.');
  const months = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 } as Record<string, number>;
  const days = { SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6 } as Record<string, number>;
  const minutes = parseCronField(fields[0], 0, 59);
  const hours = parseCronField(fields[1], 0, 23);
  const daysOfMonth = parseCronField(fields[2], 1, 31);
  const monthsSet = parseCronField(fields[3], 1, 12, months);
  const daysOfWeek = new Set(Array.from(parseCronField(fields[4], 0, 7, days)).map((day) => (day === 7 ? 0 : day)));
  const runs: Date[] = [];
  const cursor = new Date();
  cursor.setSeconds(0, 0);
  cursor.setMinutes(cursor.getMinutes() + 1);
  const limit = 366 * 24 * 60 * 3;
  for (let step = 0; step < limit && runs.length < count; step += 1) {
    const month = cursor.getMonth() + 1;
    const day = cursor.getDate();
    const weekday = cursor.getDay();
    const dayMatches = daysOfMonth.has(day) || daysOfWeek.has(weekday);
    if (monthsSet.has(month) && dayMatches && hours.has(cursor.getHours()) && minutes.has(cursor.getMinutes())) runs.push(new Date(cursor));
    cursor.setMinutes(cursor.getMinutes() + 1);
  }
  return runs;
}

function gcd(a: number, b: number): number {
  return b ? gcd(b, a % b) : a;
}

export const devRunners: Record<string, (ctx: RunContext) => Promise<RunResult>> = {
  async 'json-formatter'(ctx) {
    const input = s(ctx.values.input);
    if (!input.trim()) throw new Error('Paste some JSON first.');
    let parsed: unknown;
    try {
      parsed = JSON.parse(input);
    } catch (error) {
      throw new Error(jsonError(error as Error, input));
    }
    const mode = s(ctx.values.mode, 'format');
    if (b(ctx.values.sort, false)) parsed = sorted(parsed, 'asc');
    const indentValue = s(ctx.values.indent, '2');
    const indent = indentValue === '\t' ? '\t' : Number(indentValue) || 2;
    const output = mode === 'minify' ? JSON.stringify(parsed) : mode === 'validate' ? 'Valid JSON' : JSON.stringify(parsed, null, indent);
    return {
      kind: 'text', text: output, label: mode === 'validate' ? 'Validation result' : 'Formatted JSON', language: 'json',
      downloadName: 'hatemypdf-data.json', mime: 'application/json',
      meta: [{ label: 'Size', value: formatBytes(new TextEncoder().encode(output).length) }, { label: 'Top-level', value: Array.isArray(parsed) ? 'array' : typeof parsed }],
      note: mode === 'validate' ? 'The document parses cleanly. Switch to Beautify to see it formatted.' : undefined,
    };
  },

  async 'json-validator'(ctx) {
    const input = s(ctx.values.input);
    if (!input.trim()) throw new Error('Paste some JSON first.');
    try {
      const parsed = JSON.parse(input);
      const keys = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? Object.keys(parsed).length : Array.isArray(parsed) ? parsed.length : 0;
      return {
        kind: 'table', columns: ['Check', 'Result'], label: 'Validation passed',
        rows: [['Syntax', 'Valid JSON'], ['Top-level type', Array.isArray(parsed) ? 'array' : typeof parsed], ['Size', formatBytes(new TextEncoder().encode(input).length)], [Array.isArray(parsed) ? 'Items' : 'Keys', String(keys)]],
        note: 'This checks syntax only. Schema and business rules are not validated.',
      };
    } catch (error) {
      throw new Error(jsonError(error as Error, input));
    }
  },

  async 'json-minifier'(ctx) {
    const input = s(ctx.values.input);
    let parsed: unknown;
    try {
      parsed = JSON.parse(input);
    } catch (error) {
      throw new Error(jsonError(error as Error, input));
    }
    const output = JSON.stringify(parsed);
    const before = new TextEncoder().encode(input).length;
    const after = new TextEncoder().encode(output).length;
    return {
      kind: 'text', text: output, label: 'Minified JSON', language: 'json', downloadName: 'hatemypdf-minified.json', mime: 'application/json',
      meta: [{ label: 'Before', value: formatBytes(before) }, { label: 'After', value: formatBytes(after) }, { label: 'Saved', value: before > after ? Math.round(((before - after) / before) * 100) + '%' : '0%' }],
    };
  },

  async 'json-sort-keys'(ctx) {
    const input = s(ctx.values.input);
    let parsed: unknown;
    try {
      parsed = JSON.parse(input);
    } catch (error) {
      throw new Error(jsonError(error as Error, input));
    }
    const indentValue = s(ctx.values.indent, '2');
    const output = JSON.stringify(sorted(parsed, s(ctx.values.direction, 'asc')), null, indentValue === '\t' ? '\t' : Number(indentValue) || 2);
    return { kind: 'text', text: output, label: 'Sorted JSON', language: 'json', downloadName: 'hatemypdf-sorted.json', mime: 'application/json' };
  },

  async 'json-to-typescript'(ctx) {
    const input = s(ctx.values.input);
    let parsed: unknown;
    try {
      parsed = JSON.parse(input);
    } catch (error) {
      throw new Error(jsonError(error as Error, input));
    }
    const root = s(ctx.values.root, 'Root').replace(/[^A-Za-z0-9_$]/g, '') || 'Root';
    const output = typescriptFrom(parsed, root, [], b(ctx.values.exported, true));
    return {
      kind: 'text', text: output, label: 'TypeScript interfaces', language: 'typescript', downloadName: 'hatemypdf-types.ts', mime: 'text/plain',
      meta: [{ label: 'Interfaces', value: String((output.match(/interface /g) || []).length) }, { label: 'Lines', value: String(output.split('\n').length) }],
      note: 'Types are inferred from this sample. Add optional markers or unions where your real data differs.',
    };
  },

  async 'json-diff'(ctx) {
    let left: unknown;
    let right: unknown;
    try {
      left = JSON.parse(s(ctx.values.left));
    } catch (error) {
      throw new Error('Original JSON: ' + jsonError(error as Error, s(ctx.values.left)));
    }
    try {
      right = JSON.parse(s(ctx.values.right));
    } catch (error) {
      throw new Error('Updated JSON: ' + jsonError(error as Error, s(ctx.values.right)));
    }
    const lines: string[] = [];
    flattenJsonDiff(left, right, '', lines);
    if (!lines.length) lines.push('No differences found.');
    return {
      kind: 'text', text: lines.join('\n'), label: 'Difference report', language: 'text', downloadName: 'hatemypdf-diff.txt', mime: 'text/plain',
      meta: [
        { label: 'Added', value: String(lines.filter((line) => line.startsWith('+ ')).length) },
        { label: 'Removed', value: String(lines.filter((line) => line.startsWith('- ')).length) },
      ],
      note: 'Paths use dot notation. Arrays are compared as whole values.',
    };
  },

  async 'base64-decode'(ctx) {
    const input = s(ctx.values.input).trim();
    if (!input) throw new Error('Paste text or Base64 first.');
    const mode = s(ctx.values.mode, 'decode');
    const urlSafe = b(ctx.values.urlSafe, false);
    if (mode === 'encode') {
      let output = bytesToBase64(encoder.encode(input));
      if (urlSafe) output = output.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      return {
        kind: 'text', text: output, label: 'Base64 output', language: 'text', downloadName: 'hatemypdf-base64.txt', mime: 'text/plain',
        meta: [{ label: 'Input bytes', value: String(encoder.encode(input).length) }, { label: 'Output length', value: String(output.length) }],
      };
    }
    try {
      const bytes = base64ToBytes(input);
      const output = decoder.decode(bytes);
      return {
        kind: 'text', text: output, label: 'Decoded text', language: 'text', downloadName: 'hatemypdf-decoded.txt', mime: 'text/plain',
        meta: [{ label: 'Decoded bytes', value: String(bytes.length) }, { label: 'Characters', value: String(output.length) }],
      };
    } catch {
      throw new Error('That is not valid Base64. Check for missing padding or invalid characters.');
    }
  },

  async 'hash-generator'(ctx) {
    const input = s(ctx.values.input);
    const algo = s(ctx.values.algo, 'SHA-256');
    const bytes = await digest(algo, encoder.encode(input));
    const output = b(ctx.values.uppercase, false) ? bytesToHex(bytes).toUpperCase() : bytesToHex(bytes);
    return codeResult(output, algo + ' hash', 'text', 'hatemypdf-hash.txt', [
      { label: 'Algorithm', value: algo },
      { label: 'Digest length', value: String(bytes.length * 8) + ' bits' },
      { label: 'Input bytes', value: String(encoder.encode(input).length) },
    ]);
  },

  async 'file-hash'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose a file first.');
    const algo = s(ctx.values.algo, 'SHA-256');
    ctx.progress('Hashing ' + file.name);
    const buffer = new Uint8Array(await file.arrayBuffer());
    const bytes = await digest(algo, buffer);
    return codeResult(bytesToHex(bytes), algo + ' checksum', 'text', outputName(file.name, '-checksum', 'txt'), [
      { label: 'File', value: file.name },
      { label: 'Size', value: formatBytes(file.size) },
      { label: 'Algorithm', value: algo },
    ], 'Compare this checksum with the one published by the file provider.');
  },

  async 'hmac-generator'(ctx) {
    const message = s(ctx.values.input);
    const key = s(ctx.values.key);
    if (!key) throw new Error('Enter a secret key.');
    const algo = s(ctx.values.algo, 'SHA-256');
    const keyBytes = encoder.encode(key);
    const cryptoKey = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: algo === 'MD5' ? 'SHA-256' : algo }, false, ['sign']);
    const signature = new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(message)));
    const encoding = s(ctx.values.encoding, 'hex');
    const output = encoding === 'base64' ? bytesToBase64(signature) : bytesToHex(signature);
    return codeResult(output, 'HMAC signature', 'text', 'hatemypdf-hmac.txt', [
      { label: 'Algorithm', value: 'HMAC-' + (algo === 'MD5' ? 'SHA-256' : algo) },
      { label: 'Encoding', value: encoding },
      { label: 'Message bytes', value: String(encoder.encode(message).length) },
    ], algo === 'MD5' ? 'HMAC-MD5 is not available in the browser, so HMAC-SHA-256 was used.' : undefined);
  },

  async 'bcrypt-hash'(ctx) {
    const input = s(ctx.values.input);
    if (!input) throw new Error('Enter a password to hash.');
    const rounds = Math.max(4, Math.min(14, Math.round(n(ctx.values.rounds, 10))));
    ctx.progress('Hashing with ' + rounds + ' rounds');
    const { hash } = await import('bcryptjs');
    const output = await hash(input, rounds);
    return codeResult(output, 'Bcrypt hash', 'text', 'hatemypdf-bcrypt.txt', [
      { label: 'Cost factor', value: String(rounds) },
      { label: 'Rounds', value: String(2 ** rounds) },
      { label: 'Hash length', value: String(output.length) },
    ], 'Store only the hash. Bcrypt salts are included in the output string.');
  },

  async 'uuid-generator'(ctx) {
    const count = Math.max(1, Math.min(100, Math.round(n(ctx.values.count, 5))));
    const values = Array.from({ length: count }, () => crypto.randomUUID());
    const upper = b(ctx.values.uppercase, false);
    const output = values.map((value) => (upper ? value.toUpperCase() : value)).join('\n');
    return codeResult(output, 'UUID v4 values', 'text', 'hatemypdf-uuid.txt', [{ label: 'Count', value: String(count) }, { label: 'Version', value: '4 (random)' }]);
  },

  async 'jwt-inspector'(ctx) {
    const input = s(ctx.values.input).trim().replace(/^Bearer\s+/i, '');
    if (!input) throw new Error('Paste a JWT first.');
    const parts = input.split('.');
    if (parts.length < 2) throw new Error('A JWT needs at least a header and a payload separated by dots.');
    let header: Record<string, unknown>;
    let payload: Record<string, unknown>;
    try {
      header = JSON.parse(base64urlDecode(parts[0]));
      payload = JSON.parse(base64urlDecode(parts[1]));
    } catch {
      throw new Error('This token is not valid Base64 JSON. Check that you copied the whole value.');
    }
    const claims: [string, string][] = [];
    const now = Math.floor(Date.now() / 1000);
    if (typeof payload.exp === 'number') {
      const expired = payload.exp < now;
      claims.push(['exp', new Date(payload.exp * 1000).toLocaleString() + (expired ? ' (expired)' : ' (valid)')]);
    }
    if (typeof payload.iat === 'number') claims.push(['iat', new Date(payload.iat * 1000).toLocaleString()]);
    if (typeof payload.nbf === 'number') claims.push(['nbf', new Date(payload.nbf * 1000).toLocaleString() + (payload.nbf > now ? ' (not yet valid)' : '')]);
    if (payload.iss) claims.push(['iss', String(payload.iss)]);
    if (payload.sub) claims.push(['sub', String(payload.sub)]);
    if (payload.aud) claims.push(['aud', Array.isArray(payload.aud) ? payload.aud.join(', ') : String(payload.aud)]);
    if (payload.jti) claims.push(['jti', String(payload.jti)]);
    const alg = String(header.alg || 'unknown');
    const warning = alg.toLowerCase() === 'none' ? '<div class="warn">This token is unsigned (alg: none). Never trust it for authentication.</div>' : '';
    const body = '<h1>JWT Inspector</h1>' + warning +
      '<h2>Header</h2><pre>' + escapeHtml(JSON.stringify(header, null, 2)) + '</pre>' +
      '<h2>Payload</h2><pre>' + escapeHtml(JSON.stringify(payload, null, 2)) + '</pre>' +
      '<h2>Claims</h2><table><thead><tr><th>Claim</th><th>Value</th></tr></thead><tbody>' +
      claims.map(([claim, value]) => '<tr><td>' + escapeHtml(claim) + '</td><td>' + escapeHtml(value) + '</td></tr>').join('') +
      '</tbody></table>' +
      '<p style="color:#4b5563;font-size:13px">Signature check: this tool decodes but does not verify the signature. Verify tokens on your server with the correct key.</p>';
    return {
      kind: 'html', html: htmlDocument('JWT Inspector', body), label: 'Decoded token', downloadName: 'hatemypdf-jwt.txt', mime: 'text/plain',
      meta: [{ label: 'Algorithm', value: alg }, { label: 'Claims', value: String(Object.keys(payload).length) }, { label: 'Signature', value: parts[2] ? 'present' : 'missing' }],
    };
  },

  async 'jwt-generator'(ctx) {
    const payloadText = s(ctx.values.payload);
    const secret = s(ctx.values.secret);
    if (!secret) throw new Error('Enter a signing secret.');
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(payloadText);
    } catch (error) {
      throw new Error(jsonError(error as Error, payloadText));
    }
    const minutes = Math.max(0, n(ctx.values.expires, 60));
    const now = Math.floor(Date.now() / 1000);
    payload.iat = payload.iat ?? now;
    if (minutes > 0 && payload.exp === undefined) payload.exp = now + Math.round(minutes * 60);
    const header = { alg: 'HS256', typ: 'JWT' };
    const unsigned = base64url(encoder.encode(JSON.stringify(header))) + '.' + base64url(encoder.encode(JSON.stringify(payload)));
    const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(unsigned)));
    const token = unsigned + '.' + base64url(signature);
    return codeResult(token, 'Signed JWT', 'text', 'hatemypdf-token.txt', [
      { label: 'Algorithm', value: 'HS256' },
      { label: 'Expires', value: payload.exp ? new Date(Number(payload.exp) * 1000).toLocaleString() : 'never' },
      { label: 'Token length', value: String(token.length) },
    ], 'The secret stays in this tab. Never ship a real signing secret to a browser in production.');
  },

  async 'diff-checker'(ctx) {
    const left = s(ctx.values.left);
    const right = s(ctx.values.right);
    const granularity = s(ctx.values.granularity, 'lines');
    const ignoreCase = b(ctx.values.ignoreCase, false);
    const split = (value: string): string[] => granularity === 'chars' ? Array.from(value) : granularity === 'words' ? value.split(/(\s+)/) : value.split('\n');
    const a = split(left);
    const bList = split(right);
    const normalise = (value: string) => (ignoreCase ? value.toLowerCase() : value);
    const lines: string[] = [];
    if (a.length * bList.length > 4_000_000) throw new Error('These inputs are too large for an exact diff. Compare smaller sections or use line mode.');
    const matrix: number[][] = Array.from({ length: a.length + 1 }, () => new Array(bList.length + 1).fill(0));
    for (let i = a.length - 1; i >= 0; i -= 1) {
      for (let j = bList.length - 1; j >= 0; j -= 1) {
        matrix[i][j] = normalise(a[i]) === normalise(bList[j]) ? matrix[i + 1][j + 1] + 1 : Math.max(matrix[i + 1][j], matrix[i][j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    let added = 0;
    let removed = 0;
    const inline = granularity !== 'lines';
    while (i < a.length && j < bList.length) {
      if (normalise(a[i]) === normalise(bList[j])) {
        lines.push((inline ? '' : '  ') + a[i]);
        i += 1;
        j += 1;
      } else if (matrix[i + 1][j] >= matrix[i][j + 1]) {
        lines.push((inline ? '[-' : '- ') + a[i] + (inline ? '-]' : ''));
        removed += 1;
        i += 1;
      } else {
        lines.push((inline ? '{+' : '+ ') + bList[j] + (inline ? '+}' : ''));
        added += 1;
        j += 1;
      }
    }
    while (i < a.length) {
      lines.push((inline ? '[-' : '- ') + a[i] + (inline ? '-]' : ''));
      removed += 1;
      i += 1;
    }
    while (j < bList.length) {
      lines.push((inline ? '{+' : '+ ') + bList[j] + (inline ? '+}' : ''));
      added += 1;
      j += 1;
    }
    const output = lines.join(inline ? '' : '\n');
    return {
      kind: 'text', text: output || 'The two inputs are identical.', label: 'Differences', language: 'diff', downloadName: 'hatemypdf-diff.txt', mime: 'text/plain',
      meta: [{ label: 'Added', value: String(added) }, { label: 'Removed', value: String(removed) }, { label: 'Unchanged', value: String(a.length - removed) }],
      note: 'Lines starting with + are new, - are removed and two spaces are unchanged.',
    };
  },

  async 'regex-tester'(ctx) {
    const pattern = s(ctx.values.pattern);
    const flags = s(ctx.values.flags, 'g').replace(/[^dgimsuvy]/g, '');
    const input = s(ctx.values.input);
    let regex: RegExp;
    try {
      regex = new RegExp(pattern, flags.includes('g') ? flags : flags + 'g');
    } catch (error) {
      throw new Error('That pattern is not valid: ' + (error as Error).message);
    }
    const rows: string[][] = [];
    let highlighted = '';
    let last = 0;
    let count = 0;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(input)) && count < 500) {
      highlighted += escapeHtml(input.slice(last, match.index)) + '<mark>' + escapeHtml(match[0]) + '</mark>';
      last = match.index + match[0].length;
      rows.push([String(count + 1), match[0], String(match.index), match.slice(1).map((group) => group ?? '').join(' | ') || '-']);
      count += 1;
      if (!regex.global) break;
      if (match[0].length === 0) regex.lastIndex += 1;
    }
    highlighted += escapeHtml(input.slice(last));
    if (!rows.length) highlighted = escapeHtml(input);
    const body = '<h1>Regex Tester</h1><p style="color:#4b5563;font-size:14px">' + rows.length + ' match' + (rows.length === 1 ? '' : 'es') + ' for <code>/' + escapeHtml(pattern) + '/' + flags + '</code></p>' +
      '<pre>' + highlighted + '</pre>' +
      (rows.length ? '<table><thead><tr><th>#</th><th>Match</th><th>Index</th><th>Groups</th></tr></thead><tbody>' + rows.map((row) => '<tr>' + row.map((cell) => '<td>' + escapeHtml(cell) + '</td>').join('') + '</tr>').join('') + '</tbody></table>' : '<div class="warn">No matches in this test text.</div>');
    return {
      kind: 'html', html: htmlDocument('Regex Tester', body), label: 'Match preview', downloadName: 'hatemypdf-regex.txt', mime: 'text/plain',
      meta: [{ label: 'Matches', value: String(rows.length) }, { label: 'Pattern length', value: String(pattern.length) }],
      note: count >= 500 ? 'Only the first 500 matches are shown.' : undefined,
    };
  },

  async 'regex-escape'(ctx) {
    const input = s(ctx.values.input);
    const output = input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return codeResult(output, 'Escaped pattern', 'text', 'hatemypdf-regex.txt', [{ label: 'Characters escaped', value: String(output.length - input.length) }], 'Paste this inside a RegExp constructor or between slashes.');
  },

  async 'sql-formatter'(ctx) {
    const input = s(ctx.values.input);
    const mode = s(ctx.values.mode, 'format');
    const output = mode === 'minify' ? minifySql(input) : formatSql(input, s(ctx.values.keywordCase, 'upper') !== 'lower');
    return codeResult(output + (mode === 'minify' ? '' : '\n'), 'Formatted SQL', 'sql', 'hatemypdf-query.sql', [
      { label: 'Keywords', value: s(ctx.values.keywordCase, 'upper') },
      { label: 'Lines', value: String(output.split('\n').length) },
    ]);
  },

  async 'cron-parser'(ctx) {
    const expression = s(ctx.values.input).trim();
    if (!expression) throw new Error('Enter a cron expression.');
    const count = Math.max(1, Math.min(20, Math.round(n(ctx.values.count, 5))));
    const runs = nextCronRuns(expression, count);
    if (!runs.length) throw new Error('No upcoming runs were found in the next three years. Check the expression.');
    const rows = runs.map((run, index) => [String(index + 1), run.toLocaleString(), run.toISOString()]);
    return {
      kind: 'table', columns: ['#', 'Local time', 'UTC'], rows, label: 'Next ' + runs.length + ' runs',
      meta: [{ label: 'Expression', value: expression }, { label: 'Runs found', value: String(runs.length) }],
      note: 'Uses your local timezone and standard five-field cron syntax. Seconds and years are not supported.',
      downloadName: 'hatemypdf-cron.csv',
    };
  },

  async 'curl-to-fetch'(ctx) {
    const request = toCurlRequest(s(ctx.values.input));
    const target = s(ctx.values.target, 'fetch');
    const headers = request.headers.length ? request.headers : [];
    if (request.user) headers.push(['Authorization', 'Basic ' + btoa(request.user)]);
    if (request.cookie) headers.push(['Cookie', request.cookie]);
    if (!headers.some(([key]) => key.toLowerCase() === 'content-type') && (request.body || request.forms.length)) headers.push(['Content-Type', request.forms.length ? 'multipart/form-data' : 'application/json']);
    let parsedBody: unknown = request.body;
    let bodyIsJson = false;
    if (request.body) {
      try {
        parsedBody = JSON.parse(request.body);
        bodyIsJson = true;
      } catch {
        parsedBody = request.body;
      }
    }
    const bodyValue = bodyIsJson ? JSON.stringify(parsedBody) : JSON.stringify(request.body);
    let output = '';
    if (target === 'axios') {
      output = 'import axios from "axios";\n\nconst response = await axios.request({\n  method: "' + request.method.toLowerCase() + '",\n  url: "' + request.url + '",\n' +
        (headers.length ? '  headers: {\n' + headers.map(([key, value]) => '    "' + key + '": "' + value.replace(/"/g, '\\"') + '"').join(',\n') + '\n  },\n' : '') +
        (request.body ? '  data: ' + bodyValue + ',\n' : '') +
        '});\n\nconsole.log(response.data);';
    } else if (target === 'httpie') {
      output = 'http ' + request.method + ' ' + request.url + (headers.length ? ' \\\n' + headers.map(([key, value]) => '  "' + key + ': ' + value.replace(/"/g, '\\"') + '"').join(' \\\n') : '') +
        (request.body ? ' \\\n  <<< \'' + request.body.replace(/'/g, "'\\''") + '\'' : '');
    } else {
      const options: string[] = ['  method: "' + request.method + '"'];
      if (headers.length) options.push('  headers: {\n' + headers.map(([key, value]) => '    "' + key + '": "' + value.replace(/"/g, '\\"') + '"').join(',\n') + '\n  }');
      if (request.body) options.push('  body: ' + (bodyIsJson ? 'JSON.stringify(' + bodyValue + ')' : bodyValue));
      if (request.forms.length) options.push('  body: new FormData(form)');
      output = 'const response = await fetch("' + request.url + '", {\n' + options.join(',\n') + '\n});\n\nconst data = await response.json();\nconsole.log(data);';
    }
    return codeResult(output, target === 'axios' ? 'Axios request' : target === 'httpie' ? 'HTTPie command' : 'Fetch request', 'javascript', 'hatemypdf-request.' + (target === 'httpie' ? 'sh' : 'js'), [
      { label: 'Method', value: request.method },
      { label: 'Headers', value: String(headers.length) },
      { label: 'Body', value: request.forms.length ? 'multipart form' : request.body ? 'payload' : 'none' },
    ], request.body && !/^[\[{]/.test(request.body.trim()) ? 'The body was not valid JSON, so it was wrapped as a JSON string.' : undefined);
  },

  async 'rsa-key-generator'(ctx) {
    const bits = Math.max(2048, Math.min(4096, n(ctx.values.bits, 2048)));
    ctx.progress('Generating a ' + bits + '-bit key pair. This can take a few seconds.');
    const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: bits, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
    const publicKey = new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey));
    const privateKey = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
    const output = '# Public key\n' + pem('PUBLIC KEY', publicKey) + '\n\n# Private key\n' + pem('PRIVATE KEY', privateKey);
    return codeResult(output, 'RSA key pair (PEM)', 'text', 'hatemypdf-rsa-keys.pem', [
      { label: 'Key size', value: bits + ' bits' },
      { label: 'Public key', value: String(publicKey.length) + ' bytes' },
      { label: 'Private key', value: String(privateKey.length) + ' bytes' },
    ], 'Keep the private key secret. The download includes both keys in PEM format.');
  },
};

Object.assign(devRunners, devPresetRunners, devExtraRunners);