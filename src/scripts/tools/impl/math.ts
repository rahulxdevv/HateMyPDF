/* Everyday calculators. All arithmetic stays on the device. */
import type { Metric, RunContext, RunResult } from '../../../lib/tools/types';
import { mathExtraRunners } from './math-extra';
import { mathPresetAliases } from '../../../data/tools/generated/math';

const s = (value: unknown, fallback = ''): string => (value === undefined || value === null ? fallback : String(value));
const n = (value: unknown, fallback = 0): number => {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  return Number.isFinite(parsed) ? parsed : fallback;
};
const b = (value: unknown, fallback = false): boolean => (typeof value === 'boolean' ? value : value === 'true' ? true : value === 'false' ? false : fallback);

function fmt(value: number, digits = 2): string {
  if (!Number.isFinite(value)) return 'not defined';
  return value.toLocaleString(undefined, { maximumFractionDigits: digits });
}

function money(value: number): string {
  return value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function table(rows: (string | number)[][], columns: string[], label: string, meta: Metric[] = [], note?: string, downloadName?: string): RunResult {
  return { kind: 'table', columns, rows, label, meta, note, downloadName };
}

function textResult(text: string, label: string, meta: Metric[] = [], note?: string): RunResult {
  return { kind: 'text', text, label, downloadName: 'hatemypdf-result.txt', mime: 'text/plain', meta, note };
}

function gcd(a: number, b: number): number {
  return b ? gcd(b, Math.abs(a) % b) : Math.abs(a);
}

const LENGTH: Record<string, number> = { mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, ft: 0.3048, yd: 0.9144, mi: 1609.344 };
const WEIGHT: Record<string, number> = { mg: 0.000001, g: 0.001, kg: 1, t: 1000, oz: 0.028349523125, lb: 0.45359237 };
const DATA: Record<string, number> = { b: 1, kb: 1000, mb: 1000000, gb: 1000000000, tb: 1000000000000 };
const SPEED: Record<string, number> = { mps: 1, kmh: 1 / 3.6, mph: 0.44704, knot: 0.5144444444 };
const AREA: Record<string, number> = { mm2: 0.000001, cm2: 0.0001, m2: 1, ha: 10000, km2: 1000000, in2: 0.00064516, ft2: 0.09290304, yd2: 0.83612736, acre: 4046.8564224 };
const VOLUME: Record<string, number> = { ml: 0.001, l: 1, m3: 1000, tsp: 0.00492892159375, tbsp: 0.01478676478125, cup: 0.2365882365, floz: 0.0295735295625, gal: 3.785411784, ft3: 28.316846592 };
const TIME: Record<string, number> = { ms: 0.001, s: 1, min: 60, hour: 3600, day: 86400, week: 604800, month: 2629800, year: 31557600 };

function unitCategory(unit: string): string {
  if (unit in LENGTH) return 'length';
  if (unit in WEIGHT) return 'weight';
  if (unit in DATA) return 'data';
  if (unit in SPEED) return 'speed';
  if (unit in AREA) return 'area';
  if (unit in VOLUME) return 'volume';
  if (unit in TIME) return 'time';
  if (['c', 'f', 'k'].includes(unit)) return 'temperature';
  return 'unknown';
}

function convertUnit(value: number, from: string, to: string): number {
  const category = unitCategory(from);
  if (category !== unitCategory(to)) throw new Error('Choose two units from the same category.');
  if (category === 'temperature') {
    const celsius = from === 'c' ? value : from === 'f' ? ((value - 32) * 5) / 9 : value - 273.15;
    return to === 'c' ? celsius : to === 'f' ? (celsius * 9) / 5 + 32 : celsius + 273.15;
  }
  const factors = category === 'length' ? LENGTH : category === 'weight' ? WEIGHT : category === 'data' ? DATA : category === 'area' ? AREA : category === 'volume' ? VOLUME : category === 'time' ? TIME : SPEED;
  return (value * factors[from]) / factors[to];
}

function dateFromInput(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new Error('Pick a valid date.');
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

function daysBetween(start: Date, end: Date): number {
  return Math.round((end.getTime() - start.getTime()) / 86400000);
}

function calendarDifference(start: Date, end: Date): { years: number; months: number; days: number } {
  let years = end.getUTCFullYear() - start.getUTCFullYear();
  let months = end.getUTCMonth() - start.getUTCMonth();
  let days = end.getUTCDate() - start.getUTCDate();
  if (days < 0) {
    months -= 1;
    const previous = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 0));
    days += previous.getUTCDate();
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  return { years, months, days };
}

function parseNumbers(input: string): number[] {
  const matches = input.match(/-?\d+(?:\.\d+)?/g) || [];
  return matches.map(Number).filter((value) => Number.isFinite(value));
}

function median(sorted: number[]): number {
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function underThousand(value: number): string {
  if (value < 20) return ONES[value];
  if (value < 100) return TENS[Math.floor(value / 10)] + (value % 10 ? '-' + ONES[value % 10] : '');
  return ONES[Math.floor(value / 100)] + ' hundred' + (value % 100 ? ' ' + underThousand(value % 100) : '');
}

function indianWords(value: number): string {
  if (value === 0) return 'zero';
  const parts: string[] = [];
  const crore = Math.floor(value / 10000000);
  value %= 10000000;
  const lakh = Math.floor(value / 100000);
  value %= 100000;
  const thousand = Math.floor(value / 1000);
  value %= 1000;
  if (crore) parts.push(underThousand(crore) + ' crore');
  if (lakh) parts.push(underThousand(lakh) + ' lakh');
  if (thousand) parts.push(underThousand(thousand) + ' thousand');
  if (value) parts.push(underThousand(value));
  return parts.join(' ');
}

function westernWords(value: number): string {
  if (value === 0) return 'zero';
  const scales: [number, string][] = [[1000000000, 'billion'], [1000000, 'million'], [1000, 'thousand']];
  const parts: string[] = [];
  for (const [size, name] of scales) {
    if (value >= size) {
      parts.push(underThousand(Math.floor(value / size)) + ' ' + name);
      value %= size;
    }
  }
  if (value) parts.push(underThousand(value));
  return parts.join(' ');
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function numberToWords(input: number, currency: string): string {
  if (!Number.isFinite(input)) throw new Error('Enter a valid number.');
  const negative = input < 0;
  const absolute = Math.abs(input);
  const whole = Math.floor(absolute);
  const cents = Math.round((absolute - whole) * 100);
  if (absolute > 999999999999999) throw new Error('That number is too large to spell out.');
  let result = '';
  if (currency === 'inr') {
    result = indianWords(whole) + ' rupees';
    if (cents) result += ' and ' + indianWords(cents) + ' paise';
  } else if (currency === 'usd' || currency === 'eur') {
    const singular = currency === 'usd' ? 'dollar' : 'euro';
    const plural = currency === 'usd' ? 'dollars' : 'euros';
    const cent = currency === 'usd' ? 'cent' : 'cent';
    result = westernWords(whole) + ' ' + (whole === 1 ? singular : plural);
    if (cents) result += ' and ' + westernWords(cents) + ' ' + (cents === 1 ? cent : 'cents');
  } else {
    result = westernWords(whole);
    if (cents) result += ' point ' + String(cents).padStart(2, '0').split('').map((digit) => ONES[Number(digit)]).join(' ');
  }
  return capitalize((negative ? 'minus ' : '') + result);
}

const ROMAN: [number, string][] = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];

function toRoman(value: number): string {
  if (!Number.isInteger(value) || value < 1 || value > 3999) throw new Error('Roman numerals cover whole numbers from 1 to 3999.');
  let remaining = value;
  let output = '';
  for (const [amount, numeral] of ROMAN) {
    while (remaining >= amount) {
      output += numeral;
      remaining -= amount;
    }
  }
  return output;
}

function fromRoman(value: string): number {
  const input = value.toUpperCase().trim();
  if (!/^[MDCLXVI]+$/.test(input)) throw new Error('Use Roman numerals M, D, C, L, X, V and I only.');
  let total = 0;
  for (let i = 0; i < input.length; i += 1) {
    const current = ROMAN.find(([, numeral]) => numeral === input[i])?.[0] || 0;
    const next = ROMAN.find(([, numeral]) => numeral === input[i + 1])?.[0] || 0;
    total += current < next ? -current : current;
  }
  if (toRoman(total) !== input) throw new Error('That is not a canonical Roman numeral.');
  return total;
}

function parseBase(value: string, base: number): bigint {
  const digits = '0123456789abcdefghijklmnopqrstuvwxyz';
  const clean = value.trim().toLowerCase().replace(/^0x/, '');
  if (!clean) throw new Error('Enter a number.');
  let result = 0n;
  for (const char of clean) {
    const digit = digits.indexOf(char);
    if (digit === -1 || digit >= base) throw new Error('"' + char + '" is not a valid digit in base ' + base + '.');
    result = result * BigInt(base) + BigInt(digit);
  }
  return result;
}

function parseMatrix(input: string): number[][] {
  const rows = input.replace(/\r/g, '').split('\n').map((line) => line.trim()).filter(Boolean);
  if (!rows.length) throw new Error('Enter at least one matrix row.');
  const matrix = rows.map((line) => line.split(/[\s,]+/).map((cell) => Number(cell)));
  if (matrix.some((row) => row.some((cell) => !Number.isFinite(cell)))) throw new Error('Every matrix cell must be a number.');
  const width = matrix[0].length;
  if (matrix.some((row) => row.length !== width)) throw new Error('Every matrix row needs the same number of columns.');
  return matrix;
}

function formatMatrix(matrix: number[][]): string {
  const width = Math.max(...matrix.flat().map((value) => fmt(value, 4).length));
  return matrix.map((row) => row.map((value) => fmt(value, 4).padStart(width)).join('  ')).join('\n');
}

function determinant(matrix: number[][]): number {
  if (matrix.length !== matrix[0].length) throw new Error('The determinant needs a square matrix.');
  if (matrix.length === 1) return matrix[0][0];
  if (matrix.length === 2) return matrix[0][0] * matrix[1][1] - matrix[0][1] * matrix[1][0];
  return matrix[0].reduce((total, value, column) => {
    const minor = matrix.slice(1).map((row) => row.filter((_, index) => index !== column));
    return total + (column % 2 ? -1 : 1) * value * determinant(minor);
  }, 0);
}

function timezoneOffset(date: Date, zone: string): number {
  const formatter = new Intl.DateTimeFormat('en-US', { timeZone: zone, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const parts = Object.fromEntries(formatter.formatToParts(date).filter((part) => part.type !== 'literal').map((part) => [part.type, Number(part.value)]));
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour % 24, parts.minute, parts.second);
  return asUtc - date.getTime();
}

export const mathRunners: Record<string, (ctx: RunContext) => Promise<RunResult>> = {
  ...mathExtraRunners,

  async 'percentage-calculator'(ctx) {
    const a = n(ctx.values.a);
    const b = n(ctx.values.b);
    const mode = s(ctx.values.mode, 'of');
    let result = 0;
    let working = '';
    if (mode === 'of') {
      result = (a / 100) * b;
      working = a + '% x ' + b;
    } else if (mode === 'increase') {
      result = b * (1 + a / 100);
      working = b + ' + ' + a + '%';
    } else if (mode === 'decrease') {
      result = b * (1 - a / 100);
      working = b + ' - ' + a + '%';
    } else if (mode === 'change') {
      if (a === 0) throw new Error('The starting value cannot be zero for a percentage change.');
      result = ((b - a) / Math.abs(a)) * 100;
      working = '(' + b + ' - ' + a + ') / ' + Math.abs(a) + ' x 100';
    } else {
      if (b === 0) throw new Error('The second value cannot be zero.');
      result = (a / b) * 100;
      working = a + ' / ' + b + ' x 100';
    }
    return table([
      ['Result', fmt(result, 4) + (['change', 'reverse'].includes(mode) ? '%' : '')],
      ['Working', working],
      ['Value A', fmt(a, 4)],
      ['Value B', fmt(b, 4)],
    ], ['Item', 'Value'], 'Percentage result', [{ label: 'Result', value: fmt(result, 4) + (['change', 'reverse'].includes(mode) ? '%' : '') }]);
  },

  async 'percentage-change'(ctx) {
    const from = n(ctx.values.from);
    const to = n(ctx.values.to);
    if (from === 0) throw new Error('The original value cannot be zero.');
    const change = ((to - from) / Math.abs(from)) * 100;
    const direction = change > 0 ? 'increase' : change < 0 ? 'decrease' : 'no change';
    return table([
      ['Change', (change > 0 ? '+' : '') + fmt(change, 2) + '%'],
      ['Direction', direction],
      ['Difference', (to - from > 0 ? '+' : '') + fmt(to - from, 4)],
      ['Original', fmt(from, 4)],
      ['New value', fmt(to, 4)],
      ['Multiplier', from ? fmt(to / from, 4) + 'x' : 'not defined'],
    ], ['Item', 'Value'], 'Percentage change', [{ label: 'Change', value: (change > 0 ? '+' : '') + fmt(change, 2) + '%' }]);
  },

  async 'loan-calculator'(ctx) {
    const amount = Math.max(0, n(ctx.values.amount));
    const rate = Math.max(0, n(ctx.values.rate));
    const years = Math.max(1, n(ctx.values.years, 1));
    if (!amount) throw new Error('Enter the loan amount.');
    const months = Math.round(years * 12);
    const monthlyRate = rate / 100 / 12;
    const payment = monthlyRate === 0 ? amount / months : (amount * monthlyRate) / (1 - (1 + monthlyRate) ** -months);
    const total = payment * months;
    return table([
      ['Monthly payment', money(payment)],
      ['Number of payments', months.toLocaleString()],
      ['Total repaid', money(total)],
      ['Total interest', money(total - amount)],
      ['Interest share', fmt(((total - amount) / total) * 100, 1) + '%'],
      ['Loan amount', money(amount)],
      ['Annual rate', fmt(rate, 3) + '%'],
    ], ['Item', 'Value'], 'Loan summary', [
      { label: 'Monthly', value: money(payment) },
      { label: 'Interest', value: money(total - amount) },
    ], 'Amounts are in your local currency. The calculation assumes a fixed rate and no fees.', 'hatemypdf-loan.csv');
  },

  async 'compound-interest'(ctx) {
    const principal = Math.max(0, n(ctx.values.principal));
    const monthly = Math.max(0, n(ctx.values.monthly));
    const rate = n(ctx.values.rate) / 100;
    const years = Math.max(0, n(ctx.values.years));
    const frequency = Math.max(1, n(ctx.values.frequency, 12));
    if (!principal && !monthly) throw new Error('Enter a starting amount or a monthly contribution.');
    const monthlyRate = (1 + rate / frequency) ** (frequency / 12) - 1;
    const months = Math.round(years * 12);
    let balance = principal;
    for (let month = 0; month < months; month += 1) balance = balance * (1 + monthlyRate) + monthly;
    const contributed = principal + monthly * months;
    const interest = balance - contributed;
    const effective = ((1 + rate / frequency) ** frequency - 1) * 100;
    return table([
      ['Future balance', money(balance)],
      ['Starting amount', money(principal)],
      ['Monthly contributions', money(monthly * months)],
      ['Total contributed', money(contributed)],
      ['Interest earned', money(interest)],
      ['Effective annual rate', fmt(effective, 2) + '%'],
      ['Months invested', months.toLocaleString()],
    ], ['Item', 'Value'], 'Projected growth', [
      { label: 'Balance', value: money(balance) },
      { label: 'Interest', value: money(interest) },
    ], 'Projection only. Returns are not guaranteed and fees or taxes are excluded.', 'hatemypdf-growth.csv');
  },

  async 'tip-calculator'(ctx) {
    const bill = Math.max(0, n(ctx.values.bill));
    const tip = Math.max(0, n(ctx.values.tip, 15));
    const people = Math.max(1, Math.round(n(ctx.values.people, 1)));
    if (!bill) throw new Error('Enter the bill total.');
    const tipAmount = (bill * tip) / 100;
    const total = bill + tipAmount;
    return table([
      ['Tip amount', money(tipAmount)],
      ['Total', money(total)],
      ['Per person', money(total / people)],
      ['Tip per person', money(tipAmount / people)],
      ['Bill', money(bill)],
      ['Split', String(people) + (people === 1 ? ' person' : ' people')],
    ], ['Item', 'Value'], 'Tip and split', [{ label: 'Total', value: money(total) }, { label: 'Per person', value: money(total / people) }]);
  },

  async 'discount-calculator'(ctx) {
    const price = Math.max(0, n(ctx.values.price));
    const discount = Math.max(0, Math.min(100, n(ctx.values.discount)));
    const saved = (price * discount) / 100;
    return table([
      ['Sale price', money(price - saved)],
      ['You save', money(saved)],
      ['Original price', money(price)],
      ['Discount', fmt(discount, 2) + '%'],
      ['Effective price', fmt(((price - saved) / price) * 100, 1) + '% of original'],
    ], ['Item', 'Value'], 'Discounted price', [{ label: 'Sale price', value: money(price - saved) }]);
  },

  async 'vat-calculator'(ctx) {
    const amount = Math.max(0, n(ctx.values.amount));
    const rate = Math.max(0, n(ctx.values.rate));
    const mode = s(ctx.values.mode, 'net');
    const net = mode === 'gross' ? amount / (1 + rate / 100) : amount;
    const vat = net * (rate / 100);
    return table([
      ['Net amount', money(net)],
      ['VAT', money(vat)],
      ['Gross amount', money(net + vat)],
      ['Rate', fmt(rate, 2) + '%'],
      ['Mode', mode === 'gross' ? 'VAT removed from gross' : 'VAT added to net'],
    ], ['Item', 'Value'], 'VAT breakdown', [{ label: 'VAT', value: money(vat) }]);
  },

  async 'bmi-calculator'(ctx) {
    const unit = s(ctx.values.unit, 'metric');
    const weight = Math.max(0, n(ctx.values.weight));
    const height = Math.max(0, n(ctx.values.height));
    if (!weight || !height) throw new Error('Enter both weight and height.');
    const kg = unit === 'imperial' ? weight * 0.45359237 : weight;
    const metres = unit === 'imperial' ? height * 0.0254 : height / 100;
    const bmi = kg / (metres * metres);
    const category = bmi < 18.5 ? 'Underweight' : bmi < 25 ? 'Healthy weight' : bmi < 30 ? 'Overweight' : 'Obese';
    const low = 18.5 * metres * metres;
    const high = 24.9 * metres * metres;
    const conversion = unit === 'imperial' ? (value: number) => value / 0.45359237 : (value: number) => value;
    return table([
      ['BMI', fmt(bmi, 1)],
      ['Category', category],
      ['Healthy weight range', fmt(conversion(low), 1) + ' to ' + fmt(conversion(high), 1) + (unit === 'imperial' ? ' lb' : ' kg')],
      ['Height', fmt(height, 1) + (unit === 'imperial' ? ' in' : ' cm')],
      ['Weight', fmt(weight, 1) + (unit === 'imperial' ? ' lb' : ' kg')],
    ], ['Item', 'Value'], 'Body mass index', [{ label: 'BMI', value: fmt(bmi, 1) }], 'BMI is a general screening measure and does not account for muscle mass, age or body composition.', 'hatemypdf-bmi.csv');
  },

  async 'date-difference'(ctx) {
    const startValue = s(ctx.values.start);
    const endValue = s(ctx.values.end);
    if (!startValue || !endValue) throw new Error('Pick both dates.');
    let start = dateFromInput(startValue);
    let end = dateFromInput(endValue);
    if (b(ctx.values.includeEnd, false)) end = new Date(end.getTime() + 86400000);
    const sign = end < start ? -1 : 1;
    if (sign < 0) [start, end] = [end, start];
    const totalDays = daysBetween(start, end);
    const calendar = calendarDifference(start, end);
    let business = 0;
    for (let cursor = new Date(start); cursor < end; cursor = new Date(cursor.getTime() + 86400000)) {
      const day = cursor.getUTCDay();
      if (day !== 0 && day !== 6) business += 1;
    }
    return table([
      ['Total days', totalDays.toLocaleString()],
      ['Weeks and days', Math.floor(totalDays / 7) + ' weeks, ' + (totalDays % 7) + ' days'],
      ['Calendar difference', calendar.years + ' years, ' + calendar.months + ' months, ' + calendar.days + ' days'],
      ['Total weeks', fmt(totalDays / 7, 2)],
      ['Total months', fmt(totalDays / 30.436875, 2)],
      ['Working days', business.toLocaleString()],
      ['Hours', (totalDays * 24).toLocaleString()],
      ['Minutes', (totalDays * 1440).toLocaleString()],
    ], ['Measure', 'Result'], 'Date difference', [{ label: 'Days', value: String(totalDays) }], b(ctx.values.includeEnd, false) ? 'The end date is included, adding one day.' : undefined);
  },

  async 'age-calculator'(ctx) {
    const birthValue = s(ctx.values.birth);
    if (!birthValue) throw new Error('Pick a date of birth.');
    const birth = dateFromInput(birthValue);
    const on = s(ctx.values.on) ? dateFromInput(s(ctx.values.on)) : (() => {
      const now = new Date();
      return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
    })();
    if (on < birth) throw new Error('The reference date is before the date of birth.');
    const age = calendarDifference(birth, on);
    const totalDays = daysBetween(birth, on);
    let next = new Date(Date.UTC(on.getUTCFullYear(), birth.getUTCMonth(), birth.getUTCDate()));
    if (next < on) next = new Date(Date.UTC(on.getUTCFullYear() + 1, birth.getUTCMonth(), birth.getUTCDate()));
    return table([
      ['Age', age.years + ' years, ' + age.months + ' months, ' + age.days + ' days'],
      ['Years', String(age.years)],
      ['Total months', String(age.years * 12 + age.months)],
      ['Total days', totalDays.toLocaleString()],
      ['Total hours', (totalDays * 24).toLocaleString()],
      ['Next birthday', next.toISOString().slice(0, 10) + ' (' + daysBetween(on, next) + ' days)'],
      ['Born on a', new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' }).format(birth)],
    ], ['Measure', 'Result'], 'Age breakdown', [{ label: 'Age', value: String(age.years) + ' years' }]);
  },

  async 'timezone-converter'(ctx) {
    const value = s(ctx.values.datetime).trim();
    const from = s(ctx.values.from, 'UTC');
    const to = s(ctx.values.to, 'Asia/Kolkata');
    const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value);
    if (!match) throw new Error('Use the format YYYY-MM-DD HH:MM, for example 2026-01-31 14:30.');
    const [year, month, day, hour, minute, second] = match.slice(1).map((part) => Number(part || 0));
    if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) throw new Error('That date or time is out of range.');
    const naive = Date.UTC(year, month - 1, day, hour, minute, second);
    const offset = timezoneOffset(new Date(naive), from);
    const instant = new Date(naive - offset);
    const targetParts = new Intl.DateTimeFormat('en-CA', { timeZone: to, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(instant);
    const parts = Object.fromEntries(targetParts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
    const wall = parts.year + '-' + parts.month + '-' + parts.day + ' ' + (parts.hour === '24' ? '00' : parts.hour) + ':' + parts.minute + ':' + parts.second;
    const zoneName = new Intl.DateTimeFormat('en-GB', { timeZone: to, timeZoneName: 'short' }).formatToParts(instant).find((part) => part.type === 'timeZoneName')?.value || to;
    return table([
      ['Converted time', wall],
      ['Timezone', to + ' (' + zoneName + ')'],
      ['UTC time', instant.toISOString().replace('T', ' ').slice(0, 19) + ' UTC'],
      ['Original', value + ' ' + from],
      ['Day of week', new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: to }).format(instant)],
      ['Unix timestamp', String(Math.floor(instant.getTime() / 1000))],
    ], ['Item', 'Value'], 'Converted time', [{ label: 'Result', value: wall }], 'Daylight saving transitions are handled by your browser timezone database.');
  },

  async 'unit-converter'(ctx) {
    const value = n(ctx.values.value);
    const from = s(ctx.values.from, 'm');
    const to = s(ctx.values.to, 'ft');
    const result = convertUnit(value, from, to);
    return table([
      ['Result', fmt(result, 6) + ' ' + to],
      ['Input', fmt(value, 6) + ' ' + from],
      ['Category', unitCategory(from)],
      ['Reverse', fmt(convertUnit(result, to, from), 6) + ' ' + from],
    ], ['Item', 'Value'], 'Unit conversion', [{ label: 'Result', value: fmt(result, 6) + ' ' + to }], unitCategory(from) === 'data' ? 'Data units use decimal powers (1 KB = 1000 bytes).' : undefined);
  },

  async 'aspect-ratio-calculator'(ctx) {
    const width = Math.max(1, n(ctx.values.width, 1));
    const height = Math.max(1, n(ctx.values.height, 1));
    const newWidth = n(ctx.values.newWidth, 0);
    const newHeight = n(ctx.values.newHeight, 0);
    const divisor = gcd(Math.round(width), Math.round(height)) || 1;
    let targetWidth = newWidth;
    let targetHeight = newHeight;
    if (newWidth && !newHeight) targetHeight = (newWidth * height) / width;
    else if (!newWidth && newHeight) targetWidth = (newHeight * width) / height;
    else if (!newWidth && !newHeight) {
      targetWidth = width;
      targetHeight = height;
    }
    const ratio = width / height;
    const mismatch = newWidth && newHeight && Math.abs(newWidth / newHeight - ratio) > 0.01;
    return table([
      ['Aspect ratio', Math.round(width / divisor) + ':' + Math.round(height / divisor)],
      ['Decimal ratio', fmt(ratio, 4)],
      ['New width', fmt(targetWidth, 1) + ' px'],
      ['New height', fmt(targetHeight, 1) + ' px'],
      ['Orientation', width > height ? 'Landscape' : width < height ? 'Portrait' : 'Square'],
      ['Fit', mismatch ? 'The supplied dimensions do not match the original ratio.' : 'Dimensions preserve the original ratio.'],
    ], ['Item', 'Value'], 'Aspect ratio', [{ label: 'Ratio', value: Math.round(width / divisor) + ':' + Math.round(height / divisor) }]);
  },

  async 'px-to-rem'(ctx) {
    const value = n(ctx.values.value);
    const root = Math.max(1, n(ctx.values.root, 16));
    const mode = s(ctx.values.mode, 'px-to-rem');
    const output = mode === 'px-to-rem' ? value / root : value * root;
    return textResult(fmt(output, 4) + (mode === 'px-to-rem' ? 'rem' : 'px'), mode === 'px-to-rem' ? 'REM value' : 'Pixel value', [
      { label: 'Input', value: fmt(value, 4) + (mode === 'px-to-rem' ? ' px' : ' rem') },
      { label: 'Root size', value: fmt(root, 2) + ' px' },
    ], 'Assuming a root font size of ' + fmt(root, 2) + 'px.');
  },

  async 'dpi-calculator'(ctx) {
    const width = Math.max(1, n(ctx.values.width, 1));
    const height = Math.max(1, n(ctx.values.height, 1));
    const dpi = Math.max(1, n(ctx.values.dpi, 300));
    const inchesWide = width / dpi;
    const inchesHigh = height / dpi;
    return table([
      ['Print width', fmt(inchesWide, 2) + ' in (' + fmt(inchesWide * 2.54, 2) + ' cm)'],
      ['Print height', fmt(inchesHigh, 2) + ' in (' + fmt(inchesHigh * 2.54, 2) + ' cm)'],
      ['DPI', fmt(dpi, 0)],
      ['Pixels', width.toLocaleString() + ' x ' + height.toLocaleString()],
      ['Megapixels', fmt((width * height) / 1000000, 2) + ' MP'],
      ['Total pixels', (width * height).toLocaleString()],
    ], ['Measure', 'Result'], 'Print size', [{ label: 'Print size', value: fmt(inchesWide, 2) + ' x ' + fmt(inchesHigh, 2) + ' in' }], '300 DPI is a common target for photo-quality prints. Large-format prints can use 150 DPI.');
  },

  async 'matrix-calculator'(ctx) {
    const a = parseMatrix(s(ctx.values.a));
    const op = s(ctx.values.op, 'multiply');
    let result: number[][];
    if (op === 'transpose') {
      result = a[0].map((_, column) => a.map((row) => row[column]));
    } else if (op === 'determinant') {
      return textResult(fmt(determinant(a), 6), 'Determinant', [{ label: 'Matrix', value: a.length + ' x ' + a[0].length }], 'Determinant of matrix A.');
    } else {
      const second = parseMatrix(s(ctx.values.b));
      if (op === 'add' || op === 'subtract') {
        if (a.length !== second.length || a[0].length !== second[0].length) throw new Error('Addition and subtraction need matrices of the same size.');
        result = a.map((row, rowIndex) => row.map((value, columnIndex) => (op === 'add' ? value + second[rowIndex][columnIndex] : value - second[rowIndex][columnIndex])));
      } else {
        if (a[0].length !== second.length) throw new Error('The columns of A must match the rows of B for multiplication.');
        result = a.map((row) => second[0].map((_, column) => row.reduce((total, value, index) => total + value * second[index][column], 0)));
      }
    }
    return textResult(formatMatrix(result), 'Matrix result', [{ label: 'Size', value: result.length + ' x ' + result[0].length }], 'Separate cells with spaces or commas and rows with new lines.');
  },

  async 'binary-calculator'(ctx) {
    const base = Math.max(2, Math.min(36, n(ctx.values.base, 2)));
    const a = parseBase(s(ctx.values.a), base);
    const b = parseBase(s(ctx.values.b), base);
    const op = s(ctx.values.op, 'add');
    let result: bigint;
    if (op === 'add') result = a + b;
    else if (op === 'subtract') result = a - b;
    else if (op === 'multiply') result = a * b;
    else if (op === 'divide') {
      if (b === 0n) throw new Error('Cannot divide by zero.');
      result = a / b;
    } else if (op === 'and') result = a & b;
    else if (op === 'or') result = a | b;
    else if (op === 'xor') result = a ^ b;
    else if (op === 'shiftLeft') result = a << b;
    else result = a >> b;
    return table([
      ['Result (base ' + base + ')', result.toString(base).toUpperCase()],
      ['Binary', result.toString(2)],
      ['Octal', result.toString(8)],
      ['Decimal', result.toString(10)],
      ['Hexadecimal', result.toString(16).toUpperCase()],
      ['First operands', a.toString(10) + ' and ' + b.toString(10)],
    ], ['Base', 'Value'], 'Calculation result', [{ label: 'Result', value: result.toString(10) }]);
  },

  async 'number-base-converter'(ctx) {
    const from = Math.max(2, Math.min(36, n(ctx.values.from, 10)));
    const to = Math.max(2, Math.min(36, n(ctx.values.to, 16)));
    const value = parseBase(s(ctx.values.value), from);
    const output = value.toString(to).toUpperCase();
    return textResult(output, 'Base ' + to + ' value', [
      { label: 'Input', value: s(ctx.values.value) + ' (base ' + from + ')' },
      { label: 'Output', value: output + ' (base ' + to + ')' },
      { label: 'Decimal', value: value.toString(10) },
    ]);
  },

  async 'roman-numerals'(ctx) {
    const value = s(ctx.values.value).trim();
    if (s(ctx.values.mode, 'to-roman') === 'to-roman') {
      const number = Number(value);
      return textResult(toRoman(number), 'Roman numeral', [{ label: 'Number', value: String(number) }], 'Roman numerals cover values from 1 to 3999.');
    }
    const number = fromRoman(value);
    return textResult(String(number), 'Number', [{ label: 'Roman', value: value.toUpperCase() }]);
  },

  async 'number-to-words'(ctx) {
    const value = n(ctx.values.value);
    const currency = s(ctx.values.currency, 'none');
    const output = numberToWords(value, currency);
    return textResult(output, 'Number in words', [
      { label: 'Number', value: fmt(value, 2) },
      { label: 'Currency', value: currency === 'none' ? 'plain words' : currency.toUpperCase() },
      { label: 'Words', value: String(output.split(/\s+/).length) },
    ]);
  },

  async 'statistics-calculator'(ctx) {
    const values = parseNumbers(s(ctx.values.input));
    if (!values.length) throw new Error('Enter at least one number.');
    const sorted = [...values].sort((a, b) => a - b);
    const sum = values.reduce((total, value) => total + value, 0);
    const mean = sum / values.length;
    const variance = values.length > 1 ? values.reduce((total, value) => total + (value - mean) ** 2, 0) / (values.length - 1) : 0;
    const counts = new Map<number, number>();
    values.forEach((value) => counts.set(value, (counts.get(value) || 0) + 1));
    const maxCount = Math.max(...counts.values());
    const modes = maxCount > 1 ? Array.from(counts.entries()).filter(([, count]) => count === maxCount).map(([value]) => value) : [];
    const quartile = (fraction: number): number => {
      const position = (sorted.length - 1) * fraction;
      const lower = Math.floor(position);
      const upper = Math.ceil(position);
      return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
    };
    return table([
      ['Count', values.length.toLocaleString()],
      ['Sum', fmt(sum, 4)],
      ['Mean', fmt(mean, 4)],
      ['Median', fmt(median(sorted), 4)],
      ['Mode', modes.length ? modes.map((value) => fmt(value, 4)).join(', ') : 'no repeated value'],
      ['Minimum', fmt(sorted[0], 4)],
      ['Maximum', fmt(sorted[sorted.length - 1], 4)],
      ['Range', fmt(sorted[sorted.length - 1] - sorted[0], 4)],
      ['Sample variance', fmt(variance, 4)],
      ['Standard deviation', fmt(Math.sqrt(variance), 4)],
      ['First quartile', fmt(quartile(0.25), 4)],
      ['Third quartile', fmt(quartile(0.75), 4)],
    ], ['Measure', 'Value'], 'Descriptive statistics', [{ label: 'Mean', value: fmt(mean, 4) }, { label: 'Std dev', value: fmt(Math.sqrt(variance), 4) }], 'Variance and standard deviation use the sample formula.', 'hatemypdf-stats.csv');
  },

  async 'random-number-generator'(ctx) {
    let min = Math.round(n(ctx.values.min, 1));
    let max = Math.round(n(ctx.values.max, 100));
    if (min > max) [min, max] = [max, min];
    const count = Math.max(1, Math.min(100, Math.round(n(ctx.values.count, 5))));
    const unique = b(ctx.values.unique, false);
    const span = max - min + 1;
    if (unique && count > span) throw new Error('The range only contains ' + span + ' values, so ' + count + ' unique numbers are impossible.');
    const random = (limit: number): number => {
      const buffer = new Uint32Array(1);
      crypto.getRandomValues(buffer);
      return buffer[0] % limit;
    };
    const values: number[] = [];
    if (unique) {
      const pool = new Set<number>();
      while (pool.size < count) pool.add(min + random(span));
      values.push(...Array.from(pool));
    } else {
      for (let index = 0; index < count; index += 1) values.push(min + random(span));
    }
    return textResult(values.join(', '), 'Random numbers', [
      { label: 'Range', value: min + ' to ' + max },
      { label: 'Count', value: String(count) },
      { label: 'Unique', value: unique ? 'yes' : 'no' },
    ], 'Values come from the browser cryptographic random source.');
  },
};