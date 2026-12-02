/* Additional calculator engines generated from the focused math presets. */
import type { Metric, RunContext, RunResult } from '../../../lib/tools/types';

const s = (value: unknown, fallback = ''): string => (value === undefined || value === null ? fallback : String(value));
const n = (value: unknown, fallback = 0): number => {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  return Number.isFinite(parsed) ? parsed : fallback;
};
const fmt = (value: number, digits = 4): string => Number.isFinite(value) ? value.toLocaleString(undefined, { maximumFractionDigits: digits }) : 'not defined';
const table = (rows: (string | number)[][], columns: string[], label: string, meta: Metric[] = [], note?: string): RunResult => ({ kind: 'table', columns, rows, label, meta, note });
const textResult = (text: string, label: string, meta: Metric[] = [], note?: string): RunResult => ({ kind: 'text', text, label, meta, note, downloadName: 'hatemypdf-result.txt', mime: 'text/plain' });
const parseNumbers = (input: string): number[] => input.split(/[\s,;]+/).filter(Boolean).map(Number).filter((value) => Number.isFinite(value));

function gcd(a: number, b: number): number {
  a = Math.abs(Math.round(a));
  b = Math.abs(Math.round(b));
  while (b) [a, b] = [b, a % b];
  return a;
}

export const mathExtraRunners: Record<string, (ctx: RunContext) => Promise<RunResult>> = {
  async 'quadratic-solver'(ctx) {
    const a = n(ctx.values.a, 1);
    const b = n(ctx.values.b, 0);
    const c = n(ctx.values.c, 0);
    if (a === 0) throw new Error('a cannot be zero for a quadratic equation.');
    const discriminant = b * b - 4 * a * c;
    const vertexX = -b / (2 * a);
    const vertexY = a * vertexX * vertexX + b * vertexX + c;
    if (discriminant < 0) {
      const real = -b / (2 * a);
      const imaginary = Math.sqrt(-discriminant) / (2 * Math.abs(a));
      return table([
        ['Equation', fmt(a) + 'x² + ' + fmt(b) + 'x + ' + fmt(c) + ' = 0'],
        ['Discriminant', fmt(discriminant)],
        ['Root 1', fmt(real) + ' + ' + fmt(imaginary) + 'i'],
        ['Root 2', fmt(real) + ' - ' + fmt(imaginary) + 'i'],
        ['Vertex', '(' + fmt(vertexX) + ', ' + fmt(vertexY) + ')'],
      ], ['Measure', 'Value'], 'Quadratic result', [{ label: 'Roots', value: 'Complex' }], 'The discriminant is negative, so the roots are complex conjugates.');
    }
    const root = Math.sqrt(discriminant);
    const x1 = (-b + root) / (2 * a);
    const x2 = (-b - root) / (2 * a);
    return table([
      ['Equation', fmt(a) + 'x² + ' + fmt(b) + 'x + ' + fmt(c) + ' = 0'],
      ['Discriminant', fmt(discriminant)],
      ['Root 1', fmt(x1, 8)],
      ['Root 2', fmt(x2, 8)],
      ['Vertex', '(' + fmt(vertexX) + ', ' + fmt(vertexY) + ')'],
      ['Axis of symmetry', 'x = ' + fmt(vertexX)],
    ], ['Measure', 'Value'], 'Quadratic result', [{ label: 'Roots', value: fmt(x1, 4) + ', ' + fmt(x2, 4) }]);
  },

  async 'prime-checker'(ctx) {
    const value = Math.round(n(ctx.values.value, 0));
    if (value < 0) throw new Error('Enter a whole number of zero or more.');
    if (value < 2) return table([['Number', value], ['Prime', 'no'], ['Reason', 'Prime numbers start at 2.']], ['Measure', 'Value'], 'Prime check', [{ label: 'Prime', value: 'No' }]);
    if (value % 2 === 0) return table([['Number', value], ['Prime', value === 2 ? 'yes' : 'no'], ['Smallest factor', value === 2 ? '2' : '2']], ['Measure', 'Value'], 'Prime check', [{ label: 'Prime', value: value === 2 ? 'Yes' : 'No' }]);
    let factor = 0;
    for (let candidate = 3; candidate * candidate <= value; candidate += 2) {
      if (value % candidate === 0) { factor = candidate; break; }
    }
    const prime = !factor && value !== 1;
    return table([
      ['Number', value],
      ['Prime', prime ? 'yes' : 'no'],
      ['Smallest factor', prime ? String(value) : String(factor)],
      ['Square root', fmt(Math.sqrt(value))],
    ], ['Measure', 'Value'], 'Prime check', [{ label: 'Prime', value: prime ? 'Yes' : 'No' }]);
  },

  async 'factorial-calculator'(ctx) {
    const value = Math.round(n(ctx.values.value, 0));
    if (value < 0 || value > 170) throw new Error('Use a whole number between 0 and 170.');
    let result = 1n;
    for (let i = 2n; i <= BigInt(value); i += 1n) result *= i;
    return textResult(result.toString(), value + ' factorial', [{ label: 'Digits', value: String(result.toString().length) }, { label: 'Input', value: String(value) }], 'Factorials grow quickly; 171! exceeds the range of a standard floating-point number.');
  },

  async 'gcd-lcm-calculator'(ctx) {
    const a = Math.round(n(ctx.values.a, 1));
    const b = Math.round(n(ctx.values.b, 1));
    if (!a || !b) throw new Error('Enter two non-zero whole numbers.');
    const divisor = gcd(a, b);
    const multiple = Math.abs(a * b) / divisor;
    return table([
      ['Greatest common divisor', fmt(divisor, 0)],
      ['Least common multiple', fmt(multiple, 0)],
      ['First number', a],
      ['Second number', b],
      ['Product', a * b],
    ], ['Measure', 'Value'], 'GCD and LCM', [{ label: 'GCD', value: fmt(divisor, 0) }, { label: 'LCM', value: fmt(multiple, 0) }]);
  },

  async 'ratio-simplifier'(ctx) {
    const input = s(ctx.values.ratio, '1920:1080').trim();
    const parts = input.split(/[:/]/).map((part) => Number(part.trim()));
    if (parts.length !== 2 || !parts.every(Number.isFinite) || parts.some((value) => value <= 0)) throw new Error('Enter a ratio such as 1920:1080.');
    const divisor = gcd(parts[0], parts[1]) || 1;
    const simplified = [parts[0] / divisor, parts[1] / divisor];
    return table([
      ['Original ratio', parts[0] + ':' + parts[1]],
      ['Simplified ratio', simplified[0] + ':' + simplified[1]],
      ['Decimal', fmt(parts[0] / parts[1], 6)],
      ['Divisor', fmt(divisor, 0)],
    ], ['Measure', 'Value'], 'Simplified ratio', [{ label: 'Ratio', value: simplified[0] + ':' + simplified[1] }]);
  },

  async 'average-calculator'(ctx) {
    const values = parseNumbers(s(ctx.values.input));
    if (!values.length) throw new Error('Enter at least one number.');
    const sum = values.reduce((total, value) => total + value, 0);
    return table([
      ['Count', values.length],
      ['Sum', fmt(sum, 6)],
      ['Average', fmt(sum / values.length, 6)],
      ['Minimum', fmt(Math.min(...values), 6)],
      ['Maximum', fmt(Math.max(...values), 6)],
    ], ['Measure', 'Value'], 'Average', [{ label: 'Average', value: fmt(sum / values.length, 4) }], 'The arithmetic mean is the sum divided by the number of values.');
  },

  async 'median-calculator'(ctx) {
    const values = parseNumbers(s(ctx.values.input)).sort((a, b) => a - b);
    if (!values.length) throw new Error('Enter at least one number.');
    const middle = Math.floor(values.length / 2);
    const result = values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
    return table([
      ['Count', values.length],
      ['Median', fmt(result, 6)],
      ['Lower middle', fmt(values[middle - 1] ?? values[middle], 6)],
      ['Upper middle', fmt(values[middle], 6)],
      ['Sorted values', values.map((value) => fmt(value, 4)).join(', ')],
    ], ['Measure', 'Value'], 'Median', [{ label: 'Median', value: fmt(result, 4) }]);
  },

  async 'mode-calculator'(ctx) {
    const values = parseNumbers(s(ctx.values.input));
    if (!values.length) throw new Error('Enter at least one number.');
    const counts = new Map<number, number>();
    values.forEach((value) => counts.set(value, (counts.get(value) || 0) + 1));
    const highest = Math.max(...counts.values());
    const modes = [...counts.entries()].filter(([, count]) => count === highest).map(([value]) => value);
    return table([
      ['Count', values.length],
      ['Mode', highest > 1 ? modes.map((value) => fmt(value, 4)).join(', ') : 'no repeated value'],
      ['Frequency', highest],
      ...Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).map(([value, count]) => [String(value), count + ' time' + (count === 1 ? '' : 's')]),
    ], ['Value', 'Frequency'], 'Mode', [{ label: 'Mode', value: highest > 1 ? modes.map((value) => fmt(value, 2)).join(', ') : 'None' }]);
  },

  async 'slope-calculator'(ctx) {
    const x1 = n(ctx.values.x1), y1 = n(ctx.values.y1), x2 = n(ctx.values.x2), y2 = n(ctx.values.y2);
    const rise = y2 - y1;
    const run = x2 - x1;
    if (!run) throw new Error('The two x values must be different for a vertical line.');
    const slope = rise / run;
    const distance = Math.hypot(run, rise);
    const intercept = y1 - slope * x1;
    return table([
      ['Slope (m)', fmt(slope, 6)],
      ['Rise', fmt(rise, 6)],
      ['Run', fmt(run, 6)],
      ['Distance', fmt(distance, 6)],
      ['Equation', 'y = ' + fmt(slope, 4) + 'x ' + (intercept >= 0 ? '+ ' : '- ') + fmt(Math.abs(intercept), 4)],
      ['Angle', fmt(Math.atan(slope) * 180 / Math.PI, 2) + ' degrees'],
    ], ['Measure', 'Value'], 'Line between two points', [{ label: 'Slope', value: fmt(slope, 4) }]);
  },

  async 'triangle-area'(ctx) {
    const base = n(ctx.values.base, 0);
    const height = n(ctx.values.height, 0);
    if (base <= 0 || height <= 0) throw new Error('Base and height must be greater than zero.');
    return table([
      ['Area', fmt(base * height / 2, 6) + ' square units'],
      ['Base', fmt(base, 6)],
      ['Height', fmt(height, 6)],
      ['Formula', 'area = base x height / 2'],
    ], ['Measure', 'Value'], 'Triangle area', [{ label: 'Area', value: fmt(base * height / 2, 4) }]);
  },

  async 'circle-calculator'(ctx) {
    const radius = n(ctx.values.radius, 0);
    if (radius < 0) throw new Error('Radius cannot be negative.');
    return table([
      ['Radius', fmt(radius, 6)],
      ['Diameter', fmt(radius * 2, 6)],
      ['Circumference', fmt(2 * Math.PI * radius, 6)],
      ['Area', fmt(Math.PI * radius * radius, 6) + ' square units'],
    ], ['Measure', 'Value'], 'Circle', [{ label: 'Area', value: fmt(Math.PI * radius * radius, 4) }]);
  },

  async 'rectangle-calculator'(ctx) {
    const width = n(ctx.values.width, 0);
    const height = n(ctx.values.height, 0);
    if (width <= 0 || height <= 0) throw new Error('Width and height must be greater than zero.');
    return table([
      ['Width', fmt(width, 6)],
      ['Height', fmt(height, 6)],
      ['Area', fmt(width * height, 6) + ' square units'],
      ['Perimeter', fmt(2 * (width + height), 6)],
      ['Diagonal', fmt(Math.hypot(width, height), 6)],
    ], ['Measure', 'Value'], 'Rectangle', [{ label: 'Area', value: fmt(width * height, 4) }]);
  },

  async 'percent-error'(ctx) {
    const experimental = n(ctx.values.experimental, 0);
    const theoretical = n(ctx.values.theoretical, 0);
    if (!theoretical) throw new Error('The accepted value cannot be zero.');
    const error = Math.abs((experimental - theoretical) / theoretical) * 100;
    return table([
      ['Experimental value', fmt(experimental, 6)],
      ['Accepted value', fmt(theoretical, 6)],
      ['Absolute difference', fmt(Math.abs(experimental - theoretical), 6)],
      ['Percent error', fmt(error, 4) + '%'],
    ], ['Measure', 'Value'], 'Percent error', [{ label: 'Error', value: fmt(error, 2) + '%' }], 'Percent error is the absolute difference divided by the accepted value, multiplied by 100.');
  },

  async 'proportion-solver'(ctx) {
    const a = n(ctx.values.a, 0), b = n(ctx.values.b, 0), c = n(ctx.values.c, 0);
    if (!a || !b) throw new Error('a and b must be non-zero.');
    const x = (b * c) / a;
    return table([
      ['a / b', fmt(a, 6) + ' / ' + fmt(b, 6)],
      ['c / x', fmt(c, 6) + ' / ' + fmt(x, 6)],
      ['Missing value x', fmt(x, 6)],
      ['Check', fmt(a * x, 6) + ' = ' + fmt(b * c, 6)],
    ], ['Measure', 'Value'], 'Proportion solved', [{ label: 'x', value: fmt(x, 6) }]);
  },

  async 'exponent-calculator'(ctx) {
    const base = n(ctx.values.base, 0);
    const exponent = n(ctx.values.exponent, 0);
    const result = Math.pow(base, exponent);
    return table([
      ['Base', fmt(base, 6)],
      ['Exponent', fmt(exponent, 6)],
      ['Result', fmt(result, 8)],
      ['Scientific notation', Number.isFinite(result) ? result.toExponential(6) : 'not defined'],
    ], ['Measure', 'Value'], 'Exponent result', [{ label: 'Result', value: fmt(result, 6) }]);
  },
};
