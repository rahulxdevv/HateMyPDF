/* Remaining developer utilities kept separate to stay within file limits. */
import type { Metric, RunContext, RunResult } from '../../../lib/tools/types';

const s = (value: unknown, fallback = ''): string => value === undefined || value === null ? fallback : String(value);
const n = (value: unknown, fallback = 0): number => { const parsed = Number.parseFloat(String(value ?? '')); return Number.isFinite(parsed) ? parsed : fallback; };
const b = (value: unknown, fallback = false): boolean => typeof value === 'boolean' ? value : value === 'true' ? true : value === 'false' ? false : fallback;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function codeResult(text: string, label: string, language: string, downloadName: string, meta: Metric[] = [], note?: string): RunResult {
  return { kind: 'text', text, label, language, meta, note, downloadName };
}
function table(rows: (string | number)[][], columns: string[], label: string, meta: Metric[] = [], note?: string): RunResult {
  return { kind: 'table', columns, rows, label, meta, note };
}
function hex(bytes: Uint8Array, separator = ''): string {
  return Array.from(bytes).map((byte) => byte.toString(16).padStart(2, '0')).join(separator);
}
function b64(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}
function unb64(input: string): Uint8Array {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/=]/g, '');
  const binary = atob(normalized + '='.repeat((4 - normalized.length % 4) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}
function base32(input: string): Uint8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const char of input.replace(/=+$/, '').toUpperCase()) {
    const index = alphabet.indexOf(char);
    if (index < 0) throw new Error('That is not a valid Base32 secret.');
    bits += index.toString(2).padStart(5, '0');
  }
  const bytes = new Uint8Array(Math.floor(bits.length / 8));
  for (let index = 0; index < bytes.length; index += 1) bytes[index] = Number.parseInt(bits.slice(index * 8, index * 8 + 8), 2);
  return bytes;
}
const STATUS: Record<number, [string, string]> = {
  100: ['Continue', 'The server received the request headers and the client should proceed.'],
  200: ['OK', 'The request succeeded and the response contains the result.'],
  201: ['Created', 'A new resource was created as a result of the request.'],
  204: ['No Content', 'The request succeeded with no response body.'],
  301: ['Moved Permanently', 'The resource has permanently moved to a new URL.'],
  302: ['Found', 'The resource is temporarily available at a different URL.'],
  304: ['Not Modified', 'The cached copy is still valid and no body is needed.'],
  400: ['Bad Request', 'The server cannot process the request because of malformed input.'],
  401: ['Unauthorized', 'Authentication is required or the credentials are invalid.'],
  403: ['Forbidden', 'The server understands the request but refuses to authorise it.'],
  404: ['Not Found', 'No resource matches the requested URL.'],
  405: ['Method Not Allowed', 'The route exists but does not accept this HTTP method.'],
  409: ['Conflict', 'The request conflicts with the current state of the resource.'],
  410: ['Gone', 'The resource existed before but has been permanently removed.'],
  418: ['I Am a Teapot', 'An April Fools status kept in the HTTP standard for fun.'],
  422: ['Unprocessable Entity', 'The request is valid but cannot be processed as submitted.'],
  429: ['Too Many Requests', 'The client has hit a rate limit and should retry later.'],
  500: ['Internal Server Error', 'The server hit an unexpected condition while handling the request.'],
  502: ['Bad Gateway', 'A gateway received an invalid response from an upstream server.'],
  503: ['Service Unavailable', 'The server is overloaded or down for maintenance.'],
  504: ['Gateway Timeout', 'A gateway did not receive a timely response from upstream.'],
};
const MIME: Record<string, string> = {
  html: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', xml: 'application/xml',
  txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', pdf: 'application/pdf', zip: 'application/zip', gz: 'application/gzip',
  tar: 'application/x-tar', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  avif: 'image/avif', svg: 'image/svg+xml', ico: 'image/x-icon', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg',
  m4a: 'audio/mp4', flac: 'audio/flac', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', woff: 'font/woff',
  woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', wasm: 'application/wasm', epub: 'application/epub+zip',
};
const GITIGNORE: Record<string, string> = {
  node: '# Node\nnode_modules/\ndist/\nbuild/\n.env\n.env.*\n!.env.example\n*.log\ncoverage/',
  python: '# Python\n__pycache__/\n*.py[cod]\n*.egg-info/\n.venv/\nvenv/\n.pytest_cache/',
  java: '# Java\n*.class\nbuild/\n.gradle/\ntarget/\n*.jar\n*.war',
  macos: '# macOS\n.DS_Store\n.AppleDouble\n.LSOverride\nIcon?\n._*',
  windows: '# Windows\nThumbs.db\nThumbs.db:encryptable\nehthumbs.db\nDesktop.ini',
  jetbrains: '# JetBrains\n.idea/\n*.iml\n*.iws\nout/',
};

export const devExtraRunners: Record<string, (ctx: RunContext) => Promise<RunResult>> = {
  async 'totp-generator'(ctx) {
    const secret = s(ctx.values.secret).trim().replace(/\s+/g, '').toUpperCase();
    if (!secret) throw new Error('Enter a Base32 secret.');
    const digits = Math.max(6, Math.min(8, Math.round(n(ctx.values.digits, 6))));
    const period = Math.max(10, Math.min(120, Math.round(n(ctx.values.period, 30))));
    const keyBytes = base32(secret);
    const counter = Math.floor(Date.now() / 1000 / period);
    const buffer = new ArrayBuffer(8);
    new DataView(buffer).setUint32(4, counter, false);
    const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
    const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, buffer));
    const offset = signature[signature.length - 1] & 0x0f;
    const binary = ((signature[offset] & 0x7f) << 24) | (signature[offset + 1] << 16) | (signature[offset + 2] << 8) | signature[offset + 3];
    const code = String(binary % 10 ** digits).padStart(digits, '0');
    const remaining = period - (Math.floor(Date.now() / 1000) % period);
    return codeResult(code, 'One-time password', 'text', 'hatemypdf-totp.txt', [
      { label: 'Digits', value: String(digits) },
      { label: 'Period', value: period + ' s' },
      { label: 'Expires in', value: remaining + ' s' },
    ], 'Codes are generated locally. Never share your Base32 secret.');
  },
  async 'encrypt-text'(ctx) {
    const plain = s(ctx.values.input);
    const password = s(ctx.values.password);
    if (!plain) throw new Error('Enter some text to encrypt.');
    if (!password) throw new Error('Choose a password.');
    ctx.progress('Deriving an encryption key');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 150000, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
    ctx.progress('Encrypting');
    const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(plain)));
    const payload = 'v1.' + b64(salt) + '.' + b64(iv) + '.' + b64(encrypted);
    return codeResult(payload, 'Encrypted payload', 'text', 'hatemypdf-encrypted.txt', [
      { label: 'Algorithm', value: 'AES-256-GCM' },
      { label: 'Key derivation', value: 'PBKDF2, 150k rounds' },
    ], 'Share the payload and password separately.');
  },
  async 'decrypt-text'(ctx) {
    const payload = s(ctx.values.input).trim();
    const password = s(ctx.values.password);
    if (!payload || !password) throw new Error('Enter the payload and password.');
    const parts = payload.split('.');
    if (parts.length !== 4 || parts[0] !== 'v1') throw new Error('That payload was not produced by Encrypt Text.');
    ctx.progress('Deriving the key');
    const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: unb64(parts[1]), iterations: 150000, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    try {
      const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(parts[2]) }, key, unb64(parts[3]));
      return codeResult(decoder.decode(decrypted), 'Decrypted text', 'text', 'hatemypdf-decrypted.txt', [{ label: 'Status', value: 'verified' }]);
    } catch {
      throw new Error('The password is wrong or the payload was modified.');
    }
  },
  async 'hex-encoder'(ctx) {
    const bytes = encoder.encode(s(ctx.values.input));
    const separator = s(ctx.values.separator, 'space');
    const output = separator === 'none' ? hex(bytes) : separator === '0x' ? Array.from(bytes).map((byte) => '0x' + byte.toString(16).padStart(2, '0')).join(' ') : hex(bytes, ' ');
    return codeResult(output, 'Hexadecimal', 'text', 'hatemypdf-hex.txt', [{ label: 'Bytes', value: String(bytes.length) }]);
  },
  async 'hex-decoder'(ctx) {
    const clean = s(ctx.values.input).replace(/0x/gi, '').replace(/[^0-9a-f]/gi, '');
    if (!clean || clean.length % 2) throw new Error('Enter an even number of hexadecimal digits.');
    return codeResult(decoder.decode(new Uint8Array(clean.match(/.{2}/g)!.map((pair) => Number.parseInt(pair, 16)))), 'Decoded text', 'text', 'hatemypdf-decoded.txt');
  },
  async 'rot13'(ctx) {
    const input = s(ctx.values.input);
    return codeResult(input.replace(/[a-z]/gi, (char) => { const code = char.charCodeAt(0); const base = code <= 90 ? 65 : 97; return String.fromCharCode(base + (code - base + 13) % 26); }), 'ROT13 result', 'text', 'hatemypdf-rot13.txt');
  },
  async 'html-entities'(ctx) {
    const input = s(ctx.values.input);
    const mode = s(ctx.values.mode, 'encode');
    if (mode === 'decode') {
      const output = input.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, entity) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' } as Record<string, string>)[entity]);
      return codeResult(output, 'Decoded text', 'text', 'hatemypdf-entities.txt');
    }
    return codeResult(input.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'), 'Encoded HTML', 'html', 'hatemypdf-entities.txt');
  },
  async 'url-encoder'(ctx) {
    const input = s(ctx.values.input);
    const mode = s(ctx.values.mode, 'encode');
    const component = b(ctx.values.component, true);
    let output: string;
    try {
      output = mode === 'decode' ? decodeURIComponent(input) : component ? encodeURIComponent(input) : encodeURI(input);
    } catch {
      throw new Error('That value contains an invalid percent-escape.');
    }
    return codeResult(output, mode === 'decode' ? 'Decoded URL' : 'Encoded URL', 'text', 'hatemypdf-url.txt', [{ label: 'Mode', value: component ? 'component' : 'full URL' }]);
  },
  async 'escape-string'(ctx) {
    const input = s(ctx.values.input);
    const mode = s(ctx.values.mode, 'escape');
    let output: string;
    if (mode === 'unescape') {
      try { output = JSON.parse('"' + input.replace(/^"|"$/g, '').replace(/"/g, '\\"') + '"'); } catch { throw new Error('That escaped string could not be parsed.'); }
    } else output = JSON.stringify(input).slice(1, -1);
    return codeResult(output, mode === 'unescape' ? 'Unescaped string' : 'Escaped string', 'javascript', 'hatemypdf-string.txt');
  },
  async 'js-beautifier'(ctx) {
    const input = s(ctx.values.input);
    if (!input.trim()) throw new Error('Enter some JavaScript first.');
    const unit = s(ctx.values.indent, '2') === 'tab' ? '\t' : ' '.repeat(Math.max(1, Math.min(8, Math.round(n(ctx.values.indent, 2)))));
    let depth = 0;
    const output = input.replace(/\s+/g, ' ').replace(/\s*([{};])\s*/g, '$1\n').split('\n').map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return '';
      if (trimmed.startsWith('}')) depth = Math.max(0, depth - 1);
      const result = unit.repeat(depth) + trimmed;
      if (trimmed.endsWith('{')) depth += 1;
      return result;
    }).filter(Boolean).join('\n');
    return codeResult(output, 'Formatted JavaScript', 'javascript', 'hatemypdf-formatted.js');
  },
  async 'css-minifier'(ctx) {
    const input = s(ctx.values.input);
    if (!input.trim()) throw new Error('Enter some CSS first.');
    const output = input.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/\s*([{}:;,>])\s*/g, '$1').replace(/;}/g, '}').trim();
    return codeResult(output, 'Minified CSS', 'css', 'hatemypdf-minified.css', [
      { label: 'Before', value: input.length + ' characters' },
      { label: 'After', value: output.length + ' characters' },
    ]);
  },
  async 'xml-formatter'(ctx) {
    const input = s(ctx.values.input).trim();
    if (!input) throw new Error('Enter XML first.');
    const tokens = input.replace(/>\s*</g, '><').replace(/></g, '>\n<').split('\n');
    let depth = 0;
    const output = tokens.map((token) => {
      if (/^<\//.test(token)) depth = Math.max(0, depth - 1);
      const line = '  '.repeat(depth) + token;
      if (/^<[^!?/][^>]*[^/]>$/.test(token)) depth += 1;
      return line;
    }).join('\n');
    return codeResult(s(ctx.values.mode, 'format') === 'minify' ? input.replace(/>\s+</g, '><') : output, 'Formatted XML', 'xml', 'hatemypdf-formatted.xml');
  },
  async 'subnet-calculator'(ctx) {
    const raw = s(ctx.values.input).trim();
    const [address, prefixRaw] = raw.split('/');
    const parts = address.split('.').map(Number);
    const prefix = prefixRaw === undefined ? 32 : Number(prefixRaw);
    if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255) || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
      throw new Error('Enter an IPv4 address with an optional /prefix, such as 192.168.1.10/24.');
    }
    const ip = parts.reduce((total, part) => total * 256 + part, 0);
    const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
    const network = (ip & mask) >>> 0;
    const broadcast = (network | (~mask >>> 0)) >>> 0;
    const total = 2 ** (32 - prefix);
    const toIp = (value: number): string => [value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255].join('.');
    return table([
      ['Network', toIp(network)], ['Broadcast', toIp(broadcast)],
      ['First host', total > 2 ? toIp(network + 1) : 'none'], ['Last host', total > 2 ? toIp(broadcast - 1) : 'none'],
      ['Subnet mask', toIp(mask)], ['Prefix', '/' + prefix],
      ['Total addresses', total.toLocaleString()], ['Usable hosts', Math.max(0, total - 2).toLocaleString()],
    ], ['Property', 'Value'], 'Subnet details', [{ label: 'Network', value: toIp(network) + '/' + prefix }]);
  },
  async 'timestamp-converter'(ctx) {
    const input = s(ctx.values.input).trim();
    if (!input) throw new Error('Enter a timestamp or date.');
    let date: Date;
    if (/^-?\d+(?:\.\d+)?$/.test(input)) {
      let value = Number(input);
      const unit = s(ctx.values.unit, 'auto');
      if (unit === 's' || (unit === 'auto' && Math.abs(value) < 1e11)) value *= 1000;
      date = new Date(value);
    } else date = new Date(input);
    if (Number.isNaN(date.getTime())) throw new Error('That timestamp or date could not be parsed.');
    const formatted = new Intl.DateTimeFormat('en-GB', { timeZone: s(ctx.values.timezone, 'local') === 'utc' ? 'UTC' : undefined, dateStyle: 'full', timeStyle: 'long' }).format(date);
    return table([
      ['Formatted', formatted], ['ISO 8601', date.toISOString()],
      ['Unix seconds', String(Math.floor(date.getTime() / 1000))],
      ['Unix milliseconds', String(date.getTime())], ['UTC', date.toUTCString()],
    ], ['Format', 'Value'], 'Timestamp conversion', [{ label: 'Unix', value: String(Math.floor(date.getTime() / 1000)) }]);
  },
  async 'unix-timestamp'() {
    const now = Date.now();
    return table([
      ['Unix seconds', String(Math.floor(now / 1000))], ['Unix milliseconds', String(now)],
      ['ISO 8601', new Date(now).toISOString()], ['UTC', new Date(now).toUTCString()],
      ['Local', new Date(now).toLocaleString()],
    ], ['Format', 'Value'], 'Current Unix time', [{ label: 'Updated', value: new Date(now).toLocaleTimeString() }]);
  },
  async 'chmod-calculator'(ctx) {
    const input = s(ctx.values.input).trim();
    let mode: number;
    if (/^[0-7]{3,4}$/.test(input)) mode = Number.parseInt(input.slice(-3), 8);
    else if (/^[rwx-]{9}$/.test(input)) {
      mode = 0;
      for (let index = 0; index < 9; index += 1) if (input[index] !== '-') mode |= 1 << (8 - index);
    } else throw new Error('Enter an octal mode such as 755 or a symbolic mode such as rwxr-xr-x.');
    const symbolic = [6, 3, 0].map((shift) => ((mode >> shift) & 4 ? 'r' : '-') + ((mode >> shift) & 2 ? 'w' : '-') + ((mode >> shift) & 1 ? 'x' : '-')).join('');
    return table([
      ['Octal', mode.toString(8).padStart(3, '0')], ['Symbolic', symbolic],
      ['Owner', ((mode >> 6) & 7).toString()], ['Group', ((mode >> 3) & 7).toString()], ['Others', (mode & 7).toString()],
    ], ['Format', 'Value'], 'Permission mode', [{ label: 'Mode', value: mode.toString(8).padStart(3, '0') }]);
  },
  async 'user-agent-parser'(ctx) {
    const input = s(ctx.values.input).trim();
    if (!input) throw new Error('Enter a user agent string.');
    const browser = /Edg\/([\d.]+)/.exec(input) ? 'Edge ' + /Edg\/([\d.]+)/.exec(input)![1] : /OPR\/([\d.]+)/.exec(input) ? 'Opera ' + /OPR\/([\d.]+)/.exec(input)![1] : /Firefox\/([\d.]+)/.exec(input) ? 'Firefox ' + /Firefox\/([\d.]+)/.exec(input)![1] : /Chrome\/([\d.]+)/.exec(input) ? 'Chrome ' + /Chrome\/([\d.]+)/.exec(input)![1] : /Safari\/([\d.]+)/.exec(input) ? 'Safari ' + /Safari\/([\d.]+)/.exec(input)![1] : 'Unknown browser';
    const os = /Windows NT 10\.0/.test(input) ? 'Windows 10 or 11' : /Mac OS X/.test(input) ? 'macOS' : /Android/.test(input) ? 'Android' : /iPhone|iPad/.test(input) ? 'iOS' : /Linux/.test(input) ? 'Linux' : 'Unknown OS';
    const engine = /Gecko\//.test(input) ? 'Gecko' : /AppleWebKit\//.test(input) ? 'WebKit' : 'Unknown engine';
    return table([
      ['Browser', browser], ['Operating system', os], ['Engine', engine],
      ['Device', /Mobile|Android|iPhone/.test(input) ? 'mobile' : /iPad|Tablet/.test(input) ? 'tablet' : 'desktop'], ['Raw', input],
    ], ['Property', 'Value'], 'User agent breakdown');
  },
  async 'http-status'(ctx) {
    const query = s(ctx.values.code).trim().toLowerCase();
    const entries = Object.entries(STATUS).filter(([code, [name, description]]) => !query || code.includes(query) || name.toLowerCase().includes(query) || description.toLowerCase().includes(query));
    if (!entries.length) throw new Error('No HTTP status code matched that search.');
    return table(entries.map(([code, [name, description]]) => [code, name, description]), ['Code', 'Name', 'Meaning'], 'HTTP status codes', [{ label: 'Matches', value: String(entries.length) }]);
  },
  async 'mime-lookup'(ctx) {
    const query = s(ctx.values.input).trim().toLowerCase().replace(/^\./, '');
    if (!query) throw new Error('Enter a file extension or MIME type.');
    if (query.includes('/')) {
      const matches = Object.entries(MIME).filter(([, type]) => type === query);
      if (!matches.length) throw new Error('No common extension matched that MIME type.');
      return table(matches.map(([extension, type]) => [extension, type]), ['Extension', 'MIME type'], 'MIME type lookup', [{ label: 'Matches', value: String(matches.length) }]);
    }
    const type = MIME[query];
    if (!type) throw new Error('That extension is not in the common MIME table.');
    return table([[query, type]], ['Extension', 'MIME type'], 'MIME type lookup', [{ label: 'Type', value: type }]);
  },
  async 'gitignore-generator'(ctx) {
    const groups = ['node', 'python', 'java', 'macos', 'windows', 'jetbrains'].filter((key) => b(ctx.values[key], false));
    if (!groups.length) throw new Error('Select at least one environment.');
    const output = groups.map((key) => GITIGNORE[key]).join('\n\n') + '\n';
    return codeResult(output, '.gitignore', 'text', '.gitignore', [{ label: 'Presets', value: String(groups.length) }, { label: 'Lines', value: String(output.split('\n').length) }]);
  },
};
