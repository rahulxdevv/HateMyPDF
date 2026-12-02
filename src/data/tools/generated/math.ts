import { aliases, makeTool, number, select, text, type PresetTool } from './helpers';

const tools: PresetTool[] = [];
type Unit = [string, string];
const UNITS: Record<string, { label: string; units: Unit[]; pairs: Unit[] }> = {
  length: {
    label: 'length',
    units: [['mm', 'Millimeters'], ['cm', 'Centimeters'], ['m', 'Meters'], ['km', 'Kilometers'], ['in', 'Inches'], ['ft', 'Feet'], ['yd', 'Yards'], ['mi', 'Miles']],
    pairs: [['mm','cm'],['mm','in'],['mm','m'],['cm','in'],['cm','ft'],['cm','m'],['cm','mm'],['m','ft'],['m','in'],['m','km'],['m','mi'],['m','cm'],['m','yd'],['km','mi'],['km','m'],['km','ft'],['in','cm'],['in','mm'],['in','ft'],['in','m'],['ft','cm'],['ft','in'],['ft','m'],['ft','yd'],['yd','m'],['yd','ft'],['mi','km'],['mi','m'],['mi','ft'],['km','yd']],
  },
  weight: {
    label: 'weight',
    units: [['mg', 'Milligrams'], ['g', 'Grams'], ['kg', 'Kilograms'], ['t', 'Metric tons'], ['oz', 'Ounces'], ['lb', 'Pounds'], ['st', 'Stone']],
    pairs: [['kg','lb'],['kg','g'],['kg','oz'],['kg','st'],['lb','kg'],['lb','oz'],['lb','g'],['oz','g'],['oz','kg'],['g','mg'],['g','kg'],['g','oz'],['st','kg'],['st','lb'],['t','kg'],['t','lb'],['mg','g'],['lb','st'],['kg','t'],['oz','lb']],
  },
  data: {
    label: 'data',
    units: [['b', 'Bytes'], ['kb', 'Kilobytes'], ['mb', 'Megabytes'], ['gb', 'Gigabytes'], ['tb', 'Terabytes']],
    pairs: [['b','kb'],['kb','b'],['kb','mb'],['kb','gb'],['kb','tb'],['mb','gb'],['mb','tb'],['gb','tb'],['mb','kb'],['gb','mb'],['tb','gb'],['b','mb'],['b','gb'],['mb','b'],['gb','b']],
  },
  speed: {
    label: 'speed',
    units: [['mps', 'Meters per second'], ['kmh', 'Kilometers per hour'], ['mph', 'Miles per hour'], ['knot', 'Knots']],
    pairs: [['kmh','mph'],['mph','kmh'],['mps','kmh'],['kmh','mps'],['knot','kmh'],['kmh','knot'],['mph','mps'],['mps','mph'],['knot','mph'],['mph','knot']],
  },
  temperature: {
    label: 'temperature',
    units: [['c', 'Celsius'], ['f', 'Fahrenheit'], ['k', 'Kelvin']],
    pairs: [['c','f'],['f','c'],['c','k'],['k','c'],['f','k'],['k','f']],
  },
  area: {
    label: 'area',
    units: [['m2', 'Square meters'], ['ft2', 'Square feet'], ['cm2', 'Square centimeters'], ['in2', 'Square inches'], ['yd2', 'Square yards'], ['ha', 'Hectares'], ['acre', 'Acres'], ['km2', 'Square kilometers']],
    pairs: [['m2','ft2'],['ft2','m2'],['cm2','in2'],['in2','cm2'],['m2','yd2'],['yd2','m2'],['ha','acre'],['acre','ha']],
  },
  volume: {
    label: 'volume',
    units: [['ml', 'Milliliters'], ['l', 'Liters'], ['m3', 'Cubic meters'], ['tsp', 'Teaspoons'], ['tbsp', 'Tablespoons'], ['cup', 'Cups'], ['floz', 'Fluid ounces'], ['gal', 'US gallons'], ['ft3', 'Cubic feet']],
    pairs: [['l','gal'],['gal','l'],['ml','floz'],['floz','ml'],['l','cup'],['cup','l'],['m3','ft3'],['ft3','m3']],
  },
  time: {
    label: 'time',
    units: [['ms', 'Milliseconds'], ['s', 'Seconds'], ['min', 'Minutes'], ['hour', 'Hours'], ['day', 'Days'], ['week', 'Weeks'], ['month', 'Months'], ['year', 'Years']],
    pairs: [['hour','min'],['min','hour'],['day','hour'],['hour','day'],['week','day'],['day','week'],['year','day'],['day','year']],
  },
};

const singular: Record<string, string> = { length: 'length', weight: 'weight', data: 'data', speed: 'speed', temperature: 'temperature', area: 'area', volume: 'volume', time: 'time' };
for (const [category, entry] of Object.entries(UNITS)) {
  const labels = Object.fromEntries(entry.units);
  const options = entry.units.map(([value, label]) => ({ value, label }));
  for (const [from, to] of entry.pairs) {
    tools.push(makeTool('math', 'unit-converter', from + '-to-' + to, labels[from] + ' to ' + labels[to],
      'Convert ' + singular[category] + ' from ' + labels[from].toLowerCase() + ' to ' + labels[to].toLowerCase() + ' with an exact, device-side calculation.',
      { action: 'Convert', fields: [
        number('value', 'Value', 1, { min: 0, step: 'any', half: true }),
        select('from', 'From', from, options, { half: true }),
        select('to', 'To', to, options, { half: true }),
      ] }));
  }
}

const extras: [string, string, string, string, ReturnType<typeof makeTool>['fields'], string][] = [
  ['quadratic-solver', 'Quadratic Equation Solver', 'Solve ax squared plus bx plus c = 0 and show the discriminant, roots and vertex.', 'Solve equation', [number('a', 'a', 1, { step: 'any', half: true }), number('b', 'b', 0, { step: 'any', half: true }), number('c', 'c', 0, { step: 'any', half: true })], 'Solve roots'],
  ['prime-checker', 'Prime Number Checker', 'Test whether a whole number is prime and show its smallest factor when it is not.', 'Check number', [number('value', 'Number', 97, { min: 0, step: 1 })], 'Check number'],
  ['factorial-calculator', 'Factorial Calculator', 'Compute n factorial for a whole number and see the exact integer result.', 'Calculate factorial', [number('value', 'n', 10, { min: 0, max: 170, step: 1 })], 'Calculate'],
  ['gcd-lcm-calculator', 'GCD and LCM Calculator', 'Find the greatest common divisor and least common multiple of two whole numbers.', 'Find GCD and LCM', [number('a', 'First number', 24, { min: 1, step: 1, half: true }), number('b', 'Second number', 36, { min: 1, step: 1, half: true })], 'Calculate'],
  ['ratio-simplifier', 'Ratio Simplifier', 'Reduce a ratio such as 1920:1080 to its simplest whole-number form.', 'Simplify ratio', [text('ratio', 'Ratio', '1920:1080', { placeholder: '1920:1080', mono: true })], 'Simplify'],
  ['average-calculator', 'Average Calculator', 'Find the arithmetic mean of a list of numbers, with the sum and count shown alongside.', 'Calculate average', [{ id: 'input', label: 'Numbers', type: 'textarea', value: '12, 18, 24, 30', rows: 5, required: true, help: 'Separate numbers with commas, spaces or new lines.' }], 'Calculate mean'],
  ['median-calculator', 'Median Calculator', 'Sort a list of numbers and find the middle value, including the two-middle-value case.', 'Find median', [{ id: 'input', label: 'Numbers', type: 'textarea', value: '4, 8, 15, 16, 23, 42', rows: 5, required: true, help: 'Separate numbers with commas, spaces or new lines.' }], 'Find median'],
  ['mode-calculator', 'Mode Calculator', 'Find the most frequent value or values in a list, with a frequency table.', 'Find mode', [{ id: 'input', label: 'Numbers', type: 'textarea', value: '2, 4, 4, 6, 8, 8', rows: 5, required: true, help: 'Separate numbers with commas, spaces or new lines.' }], 'Find mode'],
  ['slope-calculator', 'Slope Calculator', 'Calculate the slope, rise, run, distance and line equation between two points.', 'Calculate slope', [number('x1', 'x1', 0, { step: 'any', half: true }), number('y1', 'y1', 0, { step: 'any', half: true }), number('x2', 'x2', 4, { step: 'any', half: true }), number('y2', 'y2', 8, { step: 'any', half: true })], 'Calculate slope'],
  ['triangle-area', 'Triangle Area Calculator', 'Find the area and perimeter of a triangle from its base and height.', 'Calculate area', [number('base', 'Base', 12, { min: 0, step: 'any', half: true }), number('height', 'Height', 8, { min: 0, step: 'any', half: true })], 'Calculate area'],
  ['circle-calculator', 'Circle Calculator', 'Get the diameter, circumference and area of a circle from its radius.', 'Calculate circle', [number('radius', 'Radius', 10, { min: 0, step: 'any' })], 'Calculate'],
  ['rectangle-calculator', 'Rectangle Calculator', 'Find the area, perimeter and diagonal of a rectangle from its width and height.', 'Calculate rectangle', [number('width', 'Width', 16, { min: 0, step: 'any', half: true }), number('height', 'Height', 9, { min: 0, step: 'any', half: true })], 'Calculate'],
  ['percent-error', 'Percent Error Calculator', 'Compare an experimental value with the accepted value and show the percentage error.', 'Calculate error', [number('experimental', 'Experimental value', 9.8, { step: 'any', half: true }), number('theoretical', 'Accepted value', 9.81, { step: 'any', half: true })], 'Calculate error'],
  ['proportion-solver', 'Proportion Solver', 'Solve a proportion a / b = c / x for the missing value x.', 'Solve proportion', [number('a', 'a', 3, { step: 'any', half: true }), number('b', 'b', 4, { step: 'any', half: true }), number('c', 'c', 9, { step: 'any', half: true })], 'Solve for x'],
  ['exponent-calculator', 'Exponent Calculator', 'Raise a base to any power, including negative and fractional exponents.', 'Calculate power', [number('base', 'Base', 2, { step: 'any', half: true }), number('exponent', 'Exponent', 10, { step: 'any', half: true })], 'Calculate'],
];

for (const [slug, name, desc, action, fields, label] of extras) {
  tools.push(makeTool('math', slug, slug, name, desc, { action, fields }));
}

export const mathPresetTools: PresetTool[] = tools;
export const mathPresetAliases = aliases(tools);
