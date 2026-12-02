/* Hand-written runners for tools that need real parsing or validation. */
import type { Metric, RunContext, RunResult } from '../../../lib/tools/types';

const s = (value: unknown, fallback = ''): string => (value === undefined || value === null ? fallback : String(value));
const n = (value: unknown, fallback = 0): number => {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  return Number.isFinite(parsed) ? parsed : fallback;
};
const b = (value: unknown): boolean => (typeof value === 'boolean' ? value : value === 'true');

function textResult(text: string, label: string, meta: Metric[] = [], note?: string, downloadName = 'hatemypdf-result.txt', mime = 'text/plain'): RunResult {
  return { kind: 'text', text, label, meta, note, downloadName, mime };
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y) {
    const next = x % y;
    x = y;
    y = next;
  }
  return x;
}

function trimNumber(value: number, digits = 8): string {
  if (!Number.isFinite(value)) return 'not defined';
  return Number(value.toFixed(digits)).toString();
}

function standardDeviation(ctx: RunContext): RunResult {
  const raw = s(ctx.values.numbers).trim();
  if (!raw) throw new Error('Enter at least two numbers.');
  const values = raw
    .split(/[\s,;]+/)
    .map((token) => token.replace(/^[+]/, ''))
    .filter(Boolean)
    .map(Number);
  if (values.length < 2 || values.some((value) => !Number.isFinite(value))) {
    throw new Error('Use two or more valid numbers, separated by commas, spaces or new lines.');
  }
  const count = values.length;
  const mean = values.reduce((total, value) => total + value, 0) / count;
  const squared = values.reduce((total, value) => total + (value - mean) ** 2, 0);
  const population = s(ctx.values.mode) === 'population';
  const variance = squared / (population ? count : count - 1);
  const deviation = Math.sqrt(variance);
  const sorted = [...values].sort((a, b) => a - b);
  const median = count % 2 ? sorted[(count - 1) / 2] : (sorted[count / 2 - 1] + sorted[count / 2]) / 2;
  const lines = [
    'Count: ' + count,
    'Mean: ' + trimNumber(mean),
    'Median: ' + trimNumber(median),
    'Sum: ' + trimNumber(values.reduce((total, value) => total + value, 0)),
    'Variance: ' + trimNumber(variance),
    'Standard deviation: ' + trimNumber(deviation),
    'Data set: ' + (population ? 'population' : 'sample'),
  ];
  return textResult(
    lines.join('\n'),
    'Standard deviation',
    [
      { label: 'Mean', value: trimNumber(mean) },
      { label: 'Variance', value: trimNumber(variance) },
      { label: 'Values', value: String(count) },
    ],
    'Uses ' + (population ? 'n' : 'n - 1') + ' in the variance denominator.',
    'standard-deviation.txt',
  );
}

function scientificNotation(ctx: RunContext): RunResult {
  const value = Number(s(ctx.values.value).trim());
  if (!Number.isFinite(value)) throw new Error('Enter a valid decimal or exponent, such as 0.00042 or 4.2e-4.');
  if (value === 0) {
    return textResult('0 = 0 x 10^0', 'Zero', [{ label: 'Scientific', value: '0 x 10^0' }]);
  }
  const sign = value < 0 ? '-' : '';
  const absolute = Math.abs(value);
  const rawExponent = Math.floor(Math.log10(absolute));
  const engineering = s(ctx.values.style) === 'engineering';
  const exponent = engineering ? Math.floor(rawExponent / 3) * 3 : rawExponent;
  const coefficient = absolute / 10 ** exponent;
  const coefficientText = trimNumber(coefficient, 10);
  const notation = sign + coefficientText + ' x 10^' + exponent;
  const plain = value.toLocaleString('en-US', { maximumSignificantDigits: 15, useGrouping: false });
  return textResult(
    'Scientific: ' + notation + '\nPlain: ' + plain + '\nExponent: ' + exponent,
    engineering ? 'Engineering notation' : 'Scientific notation',
    [
      { label: 'Coefficient', value: sign + coefficientText },
      { label: 'Exponent', value: String(exponent) },
    ],
    engineering ? 'The exponent is rounded down to a multiple of three.' : 'The coefficient is at least 1 and below 10.',
    'scientific-notation.txt',
  );
}

function fractionToDecimal(ctx: RunContext): RunResult {
  const numerator = n(ctx.values.numerator);
  const denominator = n(ctx.values.denominator);
  if (!Number.isInteger(numerator) || !Number.isInteger(denominator)) throw new Error('Use whole numbers for the numerator and denominator.');
  if (denominator === 0) throw new Error('The denominator cannot be zero.');
  const sign = numerator * denominator < 0 ? '-' : '';
  const top = Math.abs(numerator);
  const bottom = Math.abs(denominator);
  const whole = Math.floor(top / bottom);
  let remainder = top % bottom;
  let digits = '';
  let repeatAt = -1;
  const seen = new Map<number, number>();
  while (remainder && digits.length < 60) {
    if (seen.has(remainder)) {
      repeatAt = seen.get(remainder) as number;
      break;
    }
    seen.set(remainder, digits.length);
    remainder *= 10;
    digits += Math.floor(remainder / bottom);
    remainder %= bottom;
  }
  let decimal = sign + whole;
  if (digits) {
    decimal += '.' + (repeatAt >= 0 ? digits.slice(0, repeatAt) + '(' + digits.slice(repeatAt) + ')' : digits);
  }
  const reduced = numerator === 0 ? '0' : (() => {
    const divisor = gcd(numerator, denominator);
    return numerator / divisor + '/' + denominator / divisor;
  })();
  const kind = remainder === 0 ? 'terminating' : 'repeating';
  return textResult(
    'Fraction: ' + numerator + '/' + denominator + '\n' + 'Decimal: ' + decimal + '\n' + 'Reduced: ' + reduced + '\n' + 'Type: ' + kind,
    'Decimal value',
    [
      { label: 'Decimal', value: decimal },
      { label: 'Reduced fraction', value: reduced },
      { label: 'Expansion', value: kind },
    ],
    repeatAt >= 0 ? 'Digits inside the brackets repeat without end.' : 'The decimal expansion ends.',
    'fraction-to-decimal.txt',
  );
}

function decimalToFraction(ctx: RunContext): RunResult {
  const raw = s(ctx.values.value).trim().replace(/,/g, '');
  if (!/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(raw)) throw new Error('Enter a decimal such as 0.375 or -1.25.');
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error('That decimal is too large to convert.');
  const sign = value < 0 ? -1 : 1;
  const absolute = Math.abs(value);
  const text = absolute.toString();
  if (text.includes('e') || text.includes('E')) {
    throw new Error('Use a decimal without an exponent, for example 0.00042.');
  }
  const parts = text.split('.');
  const decimals = parts[1] ? parts[1].length : 0;
  const denominator = 10 ** decimals;
  const numerator = Math.round(absolute * denominator);
  const divisor = gcd(numerator, denominator) || 1;
  const finalNumerator = sign * (numerator / divisor);
  const finalDenominator = denominator / divisor;
  const fraction = finalDenominator === 1 ? String(finalNumerator) : finalNumerator + '/' + finalDenominator;
  const working = String(value) + ' = ' + numerator + '/' + denominator + ' = ' + fraction;
  return textResult(
    'Fraction: ' + fraction + '\n' + 'Working: ' + working,
    'Fraction',
    [
      { label: 'Fraction', value: fraction },
      { label: 'Decimal places', value: String(decimals) },
    ],
    'Only terminating decimals can be converted exactly.',
    'decimal-to-fraction.txt',
  );
}

function countSyllables(word: string): number {
  const clean = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!clean) return 0;
  if (clean.length <= 3) return 1;
  const groups = clean.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '').match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

function readabilityScore(ctx: RunContext): RunResult {
  const text = s(ctx.values.text).trim();
  if (!text) throw new Error('Paste some text first.');
  const words = text.match(/[\p{L}\p{N}']+/gu) || [];
  const sentenceParts = text.split(/[.!?]+(?:\s+|$)/).map((part) => part.trim()).filter(Boolean);
  if (words.length < 3) throw new Error('Add at least three words so the score has something to measure.');
  const sentences = Math.max(1, sentenceParts.length);
  const syllables = words.reduce((total, word) => total + countSyllables(word), 0);
  const wordsPerSentence = words.length / sentences;
  const syllablesPerWord = syllables / words.length;
  const ease = 206.835 - 1.015 * wordsPerSentence - 84.6 * syllablesPerWord;
  const grade = 0.39 * wordsPerSentence + 11.8 * syllablesPerWord - 15.59;
  const readingAge = grade + 5;
  const description = ease >= 80 ? 'Very easy' : ease >= 70 ? 'Easy' : ease >= 60 ? 'Plain English' : ease >= 50 ? 'Fairly difficult' : ease >= 30 ? 'Difficult' : 'Very difficult';
  const lines = [
    'Flesch reading ease: ' + trimNumber(ease, 1),
    'Flesch-Kincaid grade: ' + trimNumber(grade, 1),
    'Reading age: about ' + trimNumber(readingAge, 1) + ' years',
    'Words: ' + words.length,
    'Sentences: ' + sentences,
    'Syllables: ' + syllables,
    'Average sentence: ' + trimNumber(wordsPerSentence, 1) + ' words',
  ];
  return textResult(
    lines.join('\n'),
    'Readability',
    [
      { label: 'Reading ease', value: trimNumber(ease, 1) + ' / 100' },
      { label: 'Grade level', value: trimNumber(grade, 1) },
      { label: 'Sentences', value: String(sentences) },
    ],
    description + '. Flesch scores work best on English prose; code, lists and names distort the result.',
    'readability.txt',
  );
}

function formatSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds > 3.15e9) return 'centuries';
  if (seconds < 1) return 'less than a second';
  if (seconds < 60) return Math.round(seconds) + ' seconds';
  if (seconds < 3600) return Math.round(seconds / 60) + ' minutes';
  if (seconds < 86400) return Math.round(seconds / 3600) + ' hours';
  if (seconds < 31536000) return Math.round(seconds / 86400) + ' days';
  return Math.round(seconds / 31536000) + ' years';
}

function passwordStrength(ctx: RunContext): RunResult {
  const password = s(ctx.values.password);
  if (!password) throw new Error('Enter a password to check.');
  const pools = [
    { test: /[a-z]/, size: 26, label: 'lowercase' },
    { test: /[A-Z]/, size: 26, label: 'uppercase' },
    { test: /[0-9]/, size: 10, label: 'digits' },
    { test: /[^A-Za-z0-9]/, size: 33, label: 'symbols' },
  ];
  const used = pools.filter((pool) => pool.test.test(password));
  const poolSize = used.reduce((total, pool) => total + pool.size, 0) || 1;
  const entropy = password.length * Math.log2(poolSize);
  const guesses = 2 ** Math.min(entropy, 128) / 2;
  const crackSeconds = guesses / 1e10;
  const weakPatterns: string[] = [];
  if (/(.)\1{2,}/.test(password)) weakPatterns.push('repeated characters');
  if (/^(?:1234|abcd|qwerty|password|letmein|admin)/i.test(password)) weakPatterns.push('a common prefix');
  if (/(?:19|20)\d{2}/.test(password)) weakPatterns.push('a year');
  let strength = entropy < 35 ? 'Very weak' : entropy < 55 ? 'Weak' : entropy < 75 ? 'Fair' : entropy < 95 ? 'Strong' : 'Very strong';
  if (password.length < 10) strength = entropy < 55 ? 'Very weak' : 'Weak';
  const lines = [
    'Strength: ' + strength,
    'Entropy: ' + trimNumber(entropy, 1) + ' bits',
    'Length: ' + password.length + ' characters',
    'Character pool: ' + poolSize + ' (' + (used.map((pool) => pool.label).join(', ') || 'unknown') + ')',
    'Crack time at 10 billion guesses per second: ' + formatSeconds(crackSeconds),
  ];
  if (weakPatterns.length) lines.push('Weak patterns: ' + weakPatterns.join(', '));
  return textResult(
    lines.join('\n'),
    'Password strength',
    [
      { label: 'Strength', value: strength },
      { label: 'Entropy', value: trimNumber(entropy, 1) + ' bits' },
      { label: 'Crack time', value: formatSeconds(crackSeconds) },
    ],
    'Entropy assumes the password is random. A long phrase of common words is easier to guess than its character count suggests.',
    'password-strength.txt',
  );
}

function addBusinessDays(start: Date, days: number): Date {
  const date = new Date(start.getTime());
  const direction = days < 0 ? -1 : 1;
  let left = Math.abs(Math.trunc(days));
  while (left > 0) {
    date.setUTCDate(date.getUTCDate() + direction);
    const weekday = date.getUTCDay();
    if (weekday !== 0 && weekday !== 6) left -= 1;
  }
  return date;
}

function addMonthsClamped(date: Date, months: number): Date {
  const result = new Date(date.getTime());
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

function dateAdd(ctx: RunContext): RunResult {
  const startRaw = s(ctx.values.start).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startRaw)) throw new Error('Choose a valid start date.');
  const start = new Date(startRaw + 'T00:00:00Z');
  if (Number.isNaN(start.getTime())) throw new Error('Choose a valid start date.');
  const days = Math.trunc(n(ctx.values.days));
  const weeks = Math.trunc(n(ctx.values.weeks));
  const months = Math.trunc(n(ctx.values.months));
  const years = Math.trunc(n(ctx.values.years));
  const business = b(ctx.values.business);
  const dayTotal = days + weeks * 7;
  let result = new Date(start.getTime());
  result = business ? addBusinessDays(result, dayTotal) : new Date(result.getTime() + dayTotal * 86400000);
  result = addMonthsClamped(result, months + years * 12);
  const iso = result.toISOString().slice(0, 10);
  const formatted = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(result);
  const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' }).format(result);
  return textResult(
    iso + '\n' + formatted,
    'Resulting date',
    [
      { label: 'Date', value: iso },
      { label: 'Weekday', value: weekday },
      { label: 'Calendar days', value: String(Math.round((result.getTime() - start.getTime()) / 86400000)) },
    ],
    business ? 'Business-day mode skips Saturdays and Sundays; it does not know public holidays.' : 'Calendar days include weekends and leap days.',
    'date-add.txt',
  );
}

const MONTH_NAMES: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const DAY_NAMES: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

function parseCronField(field: string, min: number, max: number, names: Record<string, number> = {}): Set<number> {
  const output = new Set<number>();
  for (const part of field.split(',')) {
    if (!part) throw new Error('A cron field contains an empty list item.');
    const [base, stepRaw] = part.split('/');
    const step = stepRaw === undefined ? 1 : Number(stepRaw);
    if (!Number.isInteger(step) || step < 1) throw new Error('Cron steps must be positive whole numbers.');
    let start = min;
    let end = max;
    if (base !== '*') {
      const range = base.split('-');
      const parse = (token: string): number => {
        const named = names[token.toLowerCase()];
        const value = named === undefined ? Number(token) : named;
        if (!Number.isInteger(value) || value < min || value > max) throw new Error('Cron value "' + token + '" is outside ' + min + '-' + max + '.');
        return value;
      };
      start = parse(range[0]);
      end = range[1] === undefined ? (stepRaw === undefined ? start : max) : parse(range[1]);
      if (end < start) throw new Error('A cron range ends before it starts.');
    }
    for (let value = start; value <= end; value += step) output.add(value);
  }
  return output;
}

function cronNextRuns(ctx: RunContext): RunResult {
  const expression = s(ctx.values.expression).trim().replace(/\s+/g, ' ');
  const parts = expression.split(' ');
  if (parts.length !== 5) throw new Error('Use five fields: minute hour day-of-month month day-of-week.');
  const minutes = parseCronField(parts[0], 0, 59);
  const hours = parseCronField(parts[1], 0, 23);
  const daysOfMonth = parseCronField(parts[2], 1, 31);
  const months = parseCronField(parts[3], 1, 12, MONTH_NAMES);
  const daysOfWeek = parseCronField(parts[4], 0, 7, DAY_NAMES);
  if (daysOfWeek.has(7)) daysOfWeek.add(0);
  const domRestricted = parts[2] !== '*';
  const dowRestricted = parts[4] !== '*';
  const cursor = new Date();
  cursor.setSeconds(0, 0);
  cursor.setMinutes(cursor.getMinutes() + 1);
  const matches: Date[] = [];
  const limit = 366 * 24 * 60;
  for (let step = 0; step < limit && matches.length < 5; step += 1) {
    const month = cursor.getMonth() + 1;
    const day = cursor.getDate();
    const weekday = cursor.getDay();
    if (months.has(month) && hours.has(cursor.getHours()) && minutes.has(cursor.getMinutes())) {
      const domMatch = daysOfMonth.has(day);
      const dowMatch = daysOfWeek.has(weekday);
      const dayMatch = domRestricted && dowRestricted ? domMatch || dowMatch : domRestricted ? domMatch : dowRestricted ? dowMatch : true;
      if (dayMatch) matches.push(new Date(cursor.getTime()));
    }
    cursor.setMinutes(cursor.getMinutes() + 1);
  }
  if (!matches.length) throw new Error('No run time was found in the next year. Check the day and month fields.');
  const formatter = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
  const lines = matches.map((date, index) => (index + 1) + '. ' + formatter.format(date));
  return textResult(
    lines.join('\n'),
    'Next five runs',
    [
      { label: 'Next run', value: formatter.format(matches[0]) },
      { label: 'Time zone', value: Intl.DateTimeFormat().resolvedOptions().timeZone },
    ],
    'Times use this device\'s local time zone. Standard five-field cron; seconds are not supported.',
    'cron-next-runs.txt',
  );
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 1) binary += String.fromCharCode(bytes[index]);
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function base64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(value: string): Uint8Array {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/');
  return base64ToBytes(padded + '='.repeat((4 - (padded.length % 4)) % 4));
}

function decodeText(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

async function deriveAesKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 210000, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function aesEncrypt(ctx: RunContext): Promise<RunResult> {
  const text = s(ctx.values.text);
  const password = s(ctx.values.password);
  if (!text) throw new Error('Type the text you want to encrypt.');
  if (password.length < 8) throw new Error('Use a password of at least 8 characters.');
  ctx.progress('Deriving the key');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(password, salt);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text)));
  const payload = ['HMPDF1', bytesToBase64(salt), bytesToBase64(iv), bytesToBase64(cipher)].join('.');
  return textResult(
    payload,
    'Encrypted payload',
    [
      { label: 'Cipher', value: 'AES-256-GCM' },
      { label: 'Input', value: text.length + ' characters' },
      { label: 'Payload', value: payload.length + ' characters' },
    ],
    'Share the password separately from the payload. There is no recovery key; a lost password means a lost message.',
    'encrypted-text.txt',
  );
}

async function aesDecrypt(ctx: RunContext): Promise<RunResult> {
  const payload = s(ctx.values.payload).trim();
  const password = s(ctx.values.password);
  const parts = payload.split('.');
  if (parts.length !== 4 || parts[0] !== 'HMPDF1') throw new Error('That does not look like a payload from the AES Text Encryptor.');
  let salt: Uint8Array;
  let iv: Uint8Array;
  let cipher: Uint8Array;
  try {
    salt = base64ToBytes(parts[1]);
    iv = base64ToBytes(parts[2]);
    cipher = base64ToBytes(parts[3]);
  } catch {
    throw new Error('The payload contains invalid base64 data.');
  }
  if (salt.length !== 16 || iv.length !== 12 || !cipher.length) throw new Error('The payload has an unexpected structure.');
  ctx.progress('Deriving the key');
  const key = await deriveAesKey(password, salt);
  let plain: Uint8Array;
  try {
    plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher));
  } catch {
    throw new Error('Could not decrypt. Check the password and make sure the full payload was pasted.');
  }
  const text = decodeText(plain);
  return textResult(
    text,
    'Decrypted text',
    [
      { label: 'Cipher', value: 'AES-256-GCM' },
      { label: 'Output', value: text.length + ' characters' },
    ],
    'The ciphertext was authenticated before decryption. A wrong password or edited payload fails instead of returning damaged text.',
    'decrypted-text.txt',
  );
}

async function jwtVerify(ctx: RunContext): Promise<RunResult> {
  const token = s(ctx.values.token).trim();
  const secret = s(ctx.values.secret);
  if (!token || !secret) throw new Error('Paste a token and the HMAC secret.');
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('A JWT needs three dot-separated parts.');
  let header: Record<string, unknown>;
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(decodeText(base64UrlToBytes(parts[0])));
    payload = JSON.parse(decodeText(base64UrlToBytes(parts[1])));
  } catch {
    throw new Error('The token header or payload is not valid JSON.');
  }
  const alg = String(header.alg || '');
  const hashes: Record<string, string> = { HS256: 'SHA-256', HS384: 'SHA-384', HS512: 'SHA-512' };
  const hash = hashes[alg];
  if (!hash) throw new Error('Only HS256, HS384 and HS512 tokens can be verified here.');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(parts[0] + '.' + parts[1]));
  const expected = base64Url(new Uint8Array(signature));
  let signatureValid = expected.length === parts[2].length;
  if (signatureValid) {
    let difference = 0;
    for (let index = 0; index < expected.length; index += 1) difference |= expected.charCodeAt(index) ^ parts[2].charCodeAt(index);
    signatureValid = difference === 0;
  }
  const now = Math.floor(Date.now() / 1000);
  const expired = typeof payload.exp === 'number' && payload.exp <= now;
  const notYet = typeof payload.nbf === 'number' && payload.nbf > now;
  const valid = signatureValid && !expired && !notYet;
  const issued = typeof payload.iat === 'number' ? new Date(payload.iat * 1000).toISOString() : 'not set';
  const expires = typeof payload.exp === 'number' ? new Date(payload.exp * 1000).toISOString() : 'not set';
  return textResult(
    [
      'Signature: ' + (signatureValid ? 'matches' : 'does not match'),
      'Algorithm: ' + alg,
      'Issued: ' + issued,
      'Expires: ' + expires,
      expired ? 'State: expired' : notYet ? 'State: not active yet' : 'State: within its time window',
      '',
      'Payload',
      JSON.stringify(payload, null, 2),
      '',
      'Header',
      JSON.stringify(header, null, 2),
    ].join('\n'),
    valid ? 'Token verifies' : 'Token does not verify',
    [
      { label: 'Algorithm', value: alg },
      { label: 'Signature', value: signatureValid ? 'Valid' : 'Invalid' },
      { label: 'Expiry', value: expires },
    ],
    'This checks the HMAC signature and the exp and nbf claims. It does not check issuer, audience or whether the key is trusted.',
    'jwt-verification.txt',
  );
}

function secretKeyGenerator(ctx: RunContext): RunResult {
  const bits = Number(s(ctx.values.bits, '256'));
  if (![128, 192, 256].includes(bits)) throw new Error('Choose a 128, 192 or 256-bit key.');
  const encoding = s(ctx.values.encoding, 'hex');
  const bytes = crypto.getRandomValues(new Uint8Array(bits / 8));
  const key = encoding === 'base64' ? bytesToBase64(bytes) : Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return textResult(
    key,
    'Secret key',
    [
      { label: 'Size', value: bits + ' bits' },
      { label: 'Encoding', value: encoding === 'base64' ? 'Base64' : 'Hex' },
    ],
    'Treat the key like a password. Generate a new one for every application and store it in a secret manager, not in source control.',
    'secret-key.txt',
  );
}

function pasteToFile(ctx: RunContext): RunResult {
  let content = s(ctx.values.content);
  if (!content.trim()) throw new Error('Paste some content before creating a file.');
  const format = s(ctx.values.format, 'txt');
  const formats: Record<string, { ext: string; mime: string }> = {
    txt: { ext: 'txt', mime: 'text/plain' },
    md: { ext: 'md', mime: 'text/markdown' },
    html: { ext: 'html', mime: 'text/html' },
    json: { ext: 'json', mime: 'application/json' },
    csv: { ext: 'csv', mime: 'text/csv' },
  };
  const chosen = formats[format] || formats.txt;
  if (format === 'json') {
    try {
      content = JSON.stringify(JSON.parse(content), null, 2);
    } catch {
      throw new Error('That is not valid JSON. Fix the syntax or choose another format.');
    }
  }
  if (b(ctx.values.trailing)) content = content.replace(/\s+$/, '') + '\n';
  const base = s(ctx.values.filename, 'pasted-notes')
    .trim()
    .replace(/\.[a-z0-9]{1,8}$/i, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'pasted-notes';
  const bytes = new Blob([content]).size;
  const lines = content.split(/\r?\n/).length;
  return textResult(
    content,
    'File ready to download',
    [
      { label: 'File', value: base + '.' + chosen.ext },
      { label: 'Size', value: bytes < 1024 ? bytes + ' B' : (bytes / 1024).toFixed(1) + ' KB' },
      { label: 'Lines', value: String(lines) },
    ],
    'The file is created in this tab from the text above. Nothing is uploaded.',
    base + '.' + chosen.ext,
    chosen.mime + ';charset=utf-8',
  );
}

export const extraRunners: Record<string, (ctx: RunContext) => Promise<RunResult>> = {
  'standard-deviation': async (ctx) => standardDeviation(ctx),
  'scientific-notation': async (ctx) => scientificNotation(ctx),
  'fraction-to-decimal': async (ctx) => fractionToDecimal(ctx),
  'decimal-to-fraction': async (ctx) => decimalToFraction(ctx),
  'readability-score': async (ctx) => readabilityScore(ctx),
  'password-strength': async (ctx) => passwordStrength(ctx),
  'date-add': async (ctx) => dateAdd(ctx),
  'cron-next-runs': async (ctx) => cronNextRuns(ctx),
  'paste-to-file': async (ctx) => pasteToFile(ctx),
  'aes-encrypt-text': async (ctx) => aesEncrypt(ctx),
  'aes-decrypt-text': async (ctx) => aesDecrypt(ctx),
  'jwt-verify': async (ctx) => jwtVerify(ctx),
  'secret-key-generator': async (ctx) => secretKeyGenerator(ctx),
};