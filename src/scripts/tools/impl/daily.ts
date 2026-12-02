/* Daily utilities: network info, passwords, codes, colour and dice. */
import type { Metric, RunContext, RunResult } from '../../../lib/tools/types';
import { abortIfNeeded, dataUrlToBlob, escapeHtml, formatBytes, hexToRgb, rgbToHsl } from '../util';
import { dailyPresetRunners } from './daily-generated';

const s = (value: unknown, fallback = ''): string => (value === undefined || value === null ? fallback : String(value));
const n = (value: unknown, fallback = 0): number => {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  return Number.isFinite(parsed) ? parsed : fallback;
};
const b = (value: unknown, fallback = false): boolean => (typeof value === 'boolean' ? value : value === 'true' ? true : value === 'false' ? false : fallback);

function table(rows: (string | number)[][], columns: string[], label: string, meta: Metric[] = [], note?: string, downloadName?: string): RunResult {
  return { kind: 'table', columns, rows, label, meta, note, downloadName };
}

function textResult(text: string, label: string, meta: Metric[] = [], note?: string, downloadName = 'hatemypdf-result.txt'): RunResult {
  return { kind: 'text', text, label, downloadName, mime: 'text/plain', meta, note };
}

function randomInt(max: number): number {
  const buffer = new Uint32Array(1);
  crypto.getRandomValues(buffer);
  return buffer[0] % max;
}

function pick<T>(items: T[]): T {
  return items[randomInt(items.length)];
}

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = randomInt(index + 1);
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
}

function hslHex(h: number, sPercent: number, lPercent: number): string {
  const saturation = sPercent / 100;
  const lightness = lPercent / 100;
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const segment = (h % 360) / 60;
  const x = chroma * (1 - Math.abs((segment % 2) - 1));
  const [r1, g1, b1] = segment < 1 ? [chroma, x, 0] : segment < 2 ? [x, chroma, 0] : segment < 3 ? [0, chroma, x] : segment < 4 ? [0, x, chroma] : segment < 5 ? [x, 0, chroma] : [chroma, 0, x];
  const m = lightness - chroma / 2;
  return '#' + [r1, g1, b1].map((channel) => Math.round((channel + m) * 255).toString(16).padStart(2, '0')).join('');
}

async function readWithProgress(response: Response, onProgress: (received: number) => void): Promise<number> {
  const total = Number(response.headers.get('content-length')) || 0;
  if (!response.body) {
    const buffer = await response.arrayBuffer();
    onProgress(buffer.byteLength);
    return buffer.byteLength;
  }
  const reader = response.body.getReader();
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value?.byteLength || 0;
    onProgress(total ? received / total : 0);
  }
  return received;
}

export const dailyRunners: Record<string, (ctx: RunContext) => Promise<RunResult>> = {
  async 'what-is-my-ip'(ctx) {
    ctx.progress('Checking your public address');
    try {
      const response = await fetch('https://ipapi.co/json/', { signal: ctx.signal });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const data = await response.json() as Record<string, string>;
      if (!data.ip) throw new Error('No address returned');
      return table([
        ['Public IP', data.ip],
        ['Version', data.version || (data.ip.includes(':') ? 'IPv6' : 'IPv4')],
        ['City', data.city || 'not published'],
        ['Region', data.region || 'not published'],
        ['Country', [data.country_name, data.country_code].filter(Boolean).join(' / ') || 'not published'],
        ['Network', data.org || data.asn || 'not published'],
        ['Timezone', data.timezone || 'not published'],
        ['Coordinates', data.latitude && data.longitude ? data.latitude + ', ' + data.longitude : 'not published'],
      ], ['Field', 'Value'], 'Your public address', [{ label: 'IP', value: data.ip }], 'This address is what websites see. It comes from a public lookup service, so the request leaves your browser.');
    } catch (error) {
      if ((error as Error).name === 'AbortError') throw error;
      throw new Error('The address lookup failed. A network blocker or offline connection may be preventing it.');
    }
  },

  async 'password-generator'(ctx) {
    const length = Math.max(8, Math.min(64, Math.round(n(ctx.values.length, 20))));
    const count = Math.max(1, Math.min(50, Math.round(n(ctx.values.count, 0)) || 1));
    const sets: string[] = [];
    if (b(ctx.values.lower, true)) sets.push('abcdefghijklmnopqrstuvwxyz');
    if (b(ctx.values.upper, true)) sets.push('ABCDEFGHIJKLMNOPQRSTUVWXYZ');
    if (b(ctx.values.numbers, true)) sets.push('0123456789');
    if (b(ctx.values.symbols, true)) sets.push('!@#$%^&*()-_=+[]{};:,.?/');
    if (!sets.length) throw new Error('Select at least one character set.');
    const ambiguous = 'Il1O0o';
    const cleaned = sets.map((set) => (b(ctx.values.noAmbiguous, true) ? Array.from(set).filter((char) => !ambiguous.includes(char)).join('') : set));
    const pool = cleaned.join('');
    if (!pool) throw new Error('There are no characters left after removing look-alikes.');
    const passwords = Array.from({ length: count }, () => {
      const required = cleaned.map((set) => pick(Array.from(set)));
      const rest = Array.from({ length: Math.max(0, length - required.length) }, () => pick(Array.from(pool)));
      return shuffle([...required, ...rest]).join('');
    });
    const entropy = Math.round(length * Math.log2(pool.length));
    return textResult(passwords.join('\n'), count === 1 ? 'Password' : count + ' passwords', [
      { label: 'Length', value: String(length) },
      { label: 'Entropy', value: '~' + entropy + ' bits' },
      { label: 'Character pool', value: String(pool.length) },
    ], entropy < 60 ? 'This password is short. Use at least 16 characters for important accounts.' : 'Generated locally with the browser cryptographic random source. Store passwords in a manager.', 'hatemypdf-passwords.txt');
  },

  async 'qr-code-generator'(ctx) {
    const input = s(ctx.values.input);
    if (!input.trim()) throw new Error('Enter text or a URL.');
    const size = Math.max(128, Math.min(2048, Math.round(n(ctx.values.size, 512))));
    const ecc = s(ctx.values.ecc, 'M').toUpperCase() as 'L' | 'M' | 'Q' | 'H';
    const color = s(ctx.values.color, '#0E0F10');
    const background = s(ctx.values.background, '#ffffff');
    const format = s(ctx.values.format, 'png');
    const { default: QRCode } = await import('qrcode');
    if (format === 'svg') {
      const svg = await QRCode.toString(input, { type: 'svg', width: size, margin: 2, errorCorrectionLevel: ecc, color: { dark: color, light: background } });
      const blob = new Blob([svg], { type: 'image/svg+xml' });
      return { kind: 'file', blob, name: 'hatemypdf-qr.svg', mime: 'image/svg+xml', label: 'QR code', meta: [
        { label: 'Size', value: size + ' px' }, { label: 'Correction', value: ecc }, { label: 'Characters', value: String(input.length) },
      ], note: 'Vector output stays sharp at any print size.' };
    }
    const dataUrl = await QRCode.toDataURL(input, { width: size, margin: 2, errorCorrectionLevel: ecc, color: { dark: color, light: background } });
    const blob = dataUrlToBlob(dataUrl);
    return { kind: 'file', blob, name: 'hatemypdf-qr.png', mime: 'image/png', label: 'QR code', meta: [
      { label: 'Size', value: size + ' px' }, { label: 'Correction', value: ecc }, { label: 'Characters', value: String(input.length) },
    ], note: 'Test the code with a phone before printing it at scale.' };
  },

  async 'barcode-generator'(ctx) {
    const input = s(ctx.values.input).trim();
    if (!input) throw new Error('Enter a barcode value.');
    const format = s(ctx.values.format, 'CODE128');
    const barWidth = Math.max(1, Math.min(4, Math.round(n(ctx.values.width, 2))));
    const height = Math.max(40, Math.min(250, Math.round(n(ctx.values.height, 100))));
    const displayValue = b(ctx.values.displayValue, true);
    const color = s(ctx.values.color, '#0E0F10');
    const { default: JsBarcode } = await import('jsbarcode');
    const canvas = document.createElement('canvas');
    try {
      JsBarcode(canvas, input, {
        format, width: barWidth, height, displayValue, color,
        background: '#ffffff', margin: 12, font: 'ui-monospace, monospace', fontSize: 18, textMargin: 4,
      });
    } catch (error) {
      throw new Error('This value is not valid for ' + format + ': ' + (error as Error).message.replace(/^Error:\s*/, ''));
    }
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => (value ? resolve(value) : reject(new Error('The barcode could not be rendered.'))), 'image/png'));
    return { kind: 'file', blob, name: 'hatemypdf-barcode.png', mime: 'image/png', label: 'Barcode', meta: [
      { label: 'Symbology', value: format }, { label: 'Dimensions', value: canvas.width + ' x ' + canvas.height }, { label: 'Value', value: input },
    ], note: 'Print at the recommended size for your symbology so scanners can resolve the bars.' };
  },

  async 'color-picker'(ctx) {
    const hex = s(ctx.values.color, '#22c55e').toLowerCase();
    const { r, g, b: blue } = hexToRgb(hex);
    const hsl = rgbToHsl(r, g, blue);
    const steps = Math.max(0, Math.min(10, Math.round(n(ctx.values.shades, 5))));
    const shades: string[] = [];
    for (let index = steps; index >= 1; index -= 1) shades.push(hslHex(hsl.h, Math.max(0, hsl.s - index * 6), Math.max(6, hsl.l - index * 7)));
    if (steps) shades.push(hex);
    for (let index = 1; index <= steps; index += 1) shades.push(hslHex(hsl.h, Math.min(100, hsl.s + index * 3), Math.min(96, hsl.l + index * 6)));
    const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * blue) / 255;
    const rows: (string | number)[][] = [
      ['HEX', hex],
      ['RGB', 'rgb(' + r + ', ' + g + ', ' + blue + ')'],
      ['HSL', 'hsl(' + Math.round(hsl.h) + ', ' + Math.round(hsl.s) + '%, ' + Math.round(hsl.l) + '%)'],
      ['CSS variable', '--color: ' + hex + ';'],
      ['Relative luminance', luminance.toFixed(3)],
      ['Readable text', luminance > 0.5 ? 'dark text' : 'light text'],
    ];
    shades.forEach((shade, index) => rows.push(['Shade ' + (index + 1), shade]));
    return table(rows, ['Format', 'Value'], 'Colour values', [{ label: 'HEX', value: hex }, { label: 'Shades', value: String(shades.length) }], 'Copy any row value into your stylesheet.');
  },

  async 'internet-speed-test'(ctx) {
    const megabytes = Math.max(1, Math.min(50, n(ctx.values.size, 10)));
    const bytes = Math.round(megabytes * 1024 * 1024);
    ctx.progress('Measuring latency');
    const started = performance.now();
    let latency = 0;
    try {
      const ping = await fetch('https://speed.cloudflare.com/__down?bytes=10000&cache=' + Math.random(), { cache: 'no-store', signal: ctx.signal });
      await ping.arrayBuffer();
      latency = performance.now() - started;
    } catch (error) {
      if ((error as Error).name === 'AbortError') throw error;
      throw new Error('The speed test could not reach the measurement server. Check your connection or content blocker.');
    }
    ctx.progress('Downloading ' + megabytes + ' MB');
    const downloadStart = performance.now();
    let received = 0;
    try {
      const response = await fetch('https://speed.cloudflare.com/__down?bytes=' + bytes + '&cache=' + Math.random(), { cache: 'no-store', signal: ctx.signal });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      received = await readWithProgress(response, (fraction) => ctx.progress(fraction));
    } catch (error) {
      if ((error as Error).name === 'AbortError') throw error;
      throw new Error('The download test failed after ' + formatBytes(received) + '. Try a smaller test size.');
    }
    const seconds = (performance.now() - downloadStart) / 1000;
    const mbps = (received * 8) / seconds / 1e6;
    abortIfNeeded(ctx.signal);
    return table([
      ['Download', mbps.toFixed(2) + ' Mbps'],
      ['Download (MB/s)', (mbps / 8).toFixed(2) + ' MB/s'],
      ['Latency', Math.round(latency) + ' ms'],
      ['Data transferred', formatBytes(received)],
      ['Test duration', seconds.toFixed(2) + ' s'],
      ['Test size', megabytes + ' MB'],
    ], ['Metric', 'Result'], 'Connection speed', [{ label: 'Download', value: mbps.toFixed(1) + ' Mbps' }, { label: 'Latency', value: Math.round(latency) + ' ms' }], 'Browser measurements vary with Wi-Fi, load and server distance. Run the test more than once.', 'hatemypdf-speed.csv');
  },

  async 'world-clock'() {
    const zones: [string, string][] = [['UTC', 'UTC'], ['America/Los_Angeles', 'Los Angeles'], ['America/New_York', 'New York'], ['Europe/London', 'London'], ['Europe/Berlin', 'Berlin'], ['Asia/Kolkata', 'Mumbai'], ['Asia/Tokyo', 'Tokyo'], ['Australia/Sydney', 'Sydney']];
    const now = new Date();
    const rows = zones.map(([zone, city]) => {
      const time = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(now);
      const date = new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'short', day: '2-digit', month: 'short' }).format(now);
      const name = new Intl.DateTimeFormat('en-GB', { timeZone: zone, timeZoneName: 'shortOffset' }).formatToParts(now).find((part) => part.type === 'timeZoneName')?.value || 'UTC';
      return [city, time, date, name];
    });
    return table(rows, ['City', 'Time', 'Date', 'Offset'], 'World clock', [{ label: 'Local time', value: now.toLocaleTimeString() }], 'Times update when you run the tool again.');
  },

  async 'dice-roller'(ctx) {
    const count = Math.max(1, Math.min(20, Math.round(n(ctx.values.count, 2))));
    const sides = Math.max(2, Math.round(n(ctx.values.sides, 6)));
    const modifier = Math.max(-20, Math.min(20, Math.round(n(ctx.values.modifier, 0))));
    const rolls = Array.from({ length: count }, () => 1 + randomInt(sides));
    const total = rolls.reduce((sum, value) => sum + value, 0) + modifier;
    return textResult(rolls.join(' + ') + (modifier ? ' ' + (modifier > 0 ? '+' : '-') + ' ' + Math.abs(modifier) : '') + ' = ' + total, 'Dice roll', [
      { label: 'Dice', value: count + 'd' + sides },
      { label: 'Modifier', value: modifier >= 0 ? '+' + modifier : String(modifier) },
      { label: 'Total', value: String(total) },
      { label: 'Highest', value: String(Math.max(...rolls)) },
      { label: 'Lowest', value: String(Math.min(...rolls)) },
    ], 'Rolls use a cryptographic random source, not a predictable pseudo-random sequence.');
  },

  async 'random-color-generator'(ctx) {
    const count = Math.max(1, Math.min(12, Math.round(n(ctx.values.count, 6))));
    const colors = Array.from({ length: count }, () => {
      const hue = randomInt(360);
      const saturation = 48 + randomInt(33);
      const lightness = 38 + randomInt(28);
      return { hex: hslHex(hue, saturation, lightness), hue, saturation, lightness };
    });
    const rows = colors.map((color, index) => {
      const { r, g, b: blue } = hexToRgb(color.hex);
      return [String(index + 1), color.hex, 'rgb(' + r + ', ' + g + ', ' + blue + ')', 'hsl(' + color.hue + ', ' + color.saturation + '%, ' + color.lightness + '%)'];
    });
    return table(rows, ['#', 'HEX', 'RGB', 'HSL'], 'Random palette', [{ label: 'Colours', value: String(count) }], 'Colours are generated in HSL space so the palette stays visually balanced.', 'hatemypdf-palette.csv');
  },
};

Object.assign(dailyRunners, dailyPresetRunners);
