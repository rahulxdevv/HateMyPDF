import type { Field } from '../../../lib/tools/types';
import { PDF_FILE, aliases, makeTool, number, range, select, text, type PresetTool } from './helpers';

const tools: PresetTool[] = [];

const SIZES = [
  ['a4', 'A4', '210 x 297 mm'],
  ['letter', 'US Letter', '8.5 x 11 in'],
  ['legal', 'US Legal', '8.5 x 14 in'],
  ['a3', 'A3', '297 x 420 mm'],
  ['a5', 'A5', '148 x 210 mm'],
  ['b5', 'B5', '176 x 250 mm'],
  ['b4', 'B4', '250 x 353 mm'],
  ['tabloid', 'Tabloid', '11 x 17 in'],
  ['executive', 'Executive', '7.25 x 10.5 in'],
  ['a6', 'A6', '105 x 148 mm'],
] as const;

const sizeOptions = SIZES.map(([value, label]) => ({ value, label }));
const orientationOptions = [
  { value: 'portrait', label: 'Portrait' },
  { value: 'landscape', label: 'Landscape' },
];

for (const [size, label, dimensions] of SIZES) {
  for (const orientation of ['portrait', 'landscape'] as const) {
    tools.push(makeTool('pdf', 'resize-pdf', 'pdf-' + size + '-' + orientation, label + ' PDF (' + (orientation === 'portrait' ? 'Portrait' : 'Landscape') + ')',
      'Set every PDF page to ' + label + ' ' + orientation + ' (' + dimensions + ') and fit the existing content without uploading the file.',
      { file: PDF_FILE, action: 'Resize to ' + label, fields: [
        select('size', 'Page size', size, sizeOptions),
        select('orientation', 'Orientation', orientation, orientationOptions),
        range('scale', 'Content scale', 100, 50, 150, 5, '%'),
      ] }));
  }
}

const POSITIONS = [
  ['bottom-center', 'Bottom centre'],
  ['bottom-right', 'Bottom right'],
  ['bottom-left', 'Bottom left'],
  ['top-center', 'Top centre'],
  ['top-right', 'Top right'],
] as const;
const FORMATS = [
  ['n', '1'],
  ['n-of-total', '1 of 10'],
  ['page-n', 'Page 1'],
] as const;

for (const [position, positionLabel] of POSITIONS) {
  for (const [format, formatLabel] of FORMATS) {
    tools.push(makeTool('pdf', 'page-number-pdf', 'pdf-page-numbers-' + position + '-' + format.replace('n-of-total', 'of-total'),
      'Page Numbers ' + positionLabel + ' (' + formatLabel + ')',
      'Add ' + formatLabel + ' page numbers at the ' + positionLabel.toLowerCase() + ' of every PDF page, starting from the number you choose.',
      { file: PDF_FILE, action: 'Add page numbers', fields: [
        select('position', 'Position', position, POSITIONS.map(([value, label]) => ({ value, label }))),
        number('start', 'Start numbering at', 1, { min: 0, step: 1, half: true }),
        select('format', 'Format', format, FORMATS.map(([value, label]) => ({ value, label })), { half: true }),
        range('size', 'Font size', 10, 7, 18, 1, ' pt'),
      ] }));
  }
}
tools.push(makeTool('pdf', 'page-number-pdf', 'pdf-page-numbers-compact', 'Compact Page Numbers',
  'Add small page numbers to the bottom centre of a PDF for a quiet, book-like finish.',
  { file: PDF_FILE, action: 'Add page numbers', fields: [
    select('position', 'Position', 'bottom-center', POSITIONS.map(([value, label]) => ({ value, label }))),
    number('start', 'Start numbering at', 1, { min: 0, step: 1, half: true }),
    select('format', 'Format', 'n', FORMATS.map(([value, label]) => ({ value, label })), { half: true }),
    range('size', 'Font size', 8, 7, 14, 1, ' pt'),
  ] }));

const WATERMARKS = ['DRAFT', 'CONFIDENTIAL', 'SAMPLE', 'COPY', 'VOID', 'PAID', 'INTERNAL', 'ORIGINAL', 'FINAL', 'REVIEW', 'DO NOT COPY', 'ARCHIVE', 'UNCONTROLLED', 'APPROVED', 'EXPIRED', 'TRAINING', 'SPECIMEN', 'DUPLICATE', 'PERSONAL', 'RESTRICTED'];
for (const mark of WATERMARKS) {
  tools.push(makeTool('pdf', 'watermark-pdf', 'watermark-' + mark.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-pdf', mark.charAt(0) + mark.slice(1).toLowerCase() + ' PDF Watermark',
    'Stamp a ' + mark + ' watermark across every PDF page with adjustable opacity and placement.',
    { file: PDF_FILE, action: 'Add watermark', fields: [
      text('text', 'Watermark text', mark, { required: true }),
      range('opacity', 'Opacity', 22, 5, 80, 5, '%'),
      select('position', 'Position', 'center', [{ value: 'center', label: 'Centre of every page' }, { value: 'header', label: 'Top of every page' }, { value: 'footer', label: 'Bottom of every page' }]),
      select('angle', 'Angle', '45', [{ value: '45', label: 'Diagonal (45 degrees)' }, { value: '0', label: 'Horizontal' }]),
      text('pages', 'Pages', '', { placeholder: 'All pages', mono: true }),
    ] }));
}

for (const margin of [10, 15, 20, 25, 30, 40, 50, 60]) {
  tools.push(makeTool('pdf', 'pdf-margins', 'pdf-margins-' + margin + 'mm', margin + ' mm PDF Margins',
    'Add a clean ' + margin + ' millimetre white margin around every PDF page, ready for printing or binding.',
    { file: PDF_FILE, action: 'Add margins', fields: [range('margin', 'Margin', margin, 8, 96, 4, ' pt')] }));
}

const COMPRESSION = [
  ['light', 'Light PDF Compression', 'Trim document structure while keeping every page intact.', 'light', 120],
  ['balanced', 'Balanced PDF Compression', 'Flatten form fields and rebuild the file for a smaller everyday PDF.', 'balanced', 120],
  ['strong-72', 'Strong PDF Compression (72 DPI)', 'Rebuild pages as compact images at 72 DPI for the smallest output.', 'strong', 72],
  ['strong-96', 'Strong PDF Compression (96 DPI)', 'Rasterise pages at 96 DPI for a small file that still reads on screen.', 'strong', 96],
  ['strong-120', 'Strong PDF Compression (120 DPI)', 'Rebuild image-heavy pages at 120 DPI with a balanced quality trade-off.', 'strong', 120],
  ['strong-150', 'Strong PDF Compression (150 DPI)', 'Rasterise pages at 150 DPI for sharper text and a moderate file size.', 'strong', 150],
  ['strong-180', 'Strong PDF Compression (180 DPI)', 'Rebuild pages at 180 DPI when image quality matters more than the last few kilobytes.', 'strong', 180],
  ['strong-200', 'Strong PDF Compression (200 DPI)', 'Rasterise pages at 200 DPI for near-print quality with a rebuilt document structure.', 'strong', 200],
] as const;
for (const [slugPart, name, desc, level, dpi] of COMPRESSION) {
  tools.push(makeTool('pdf', 'compress-pdf', 'compress-pdf-' + slugPart, name, desc + ' Everything stays in your browser.',
    { file: PDF_FILE, action: 'Compress PDF', fields: [
      select('level', 'Compression level', level, [{ value: 'light', label: 'Light - trim structure only' }, { value: 'balanced', label: 'Balanced - recommended' }, { value: 'strong', label: 'Strong - rebuild pages as images' }]),
      range('dpi', 'Raster resolution', dpi, 72, 200, 4, ' DPI'),
    ] }));
}

for (const scale of ['1', '1.5', '2', '2.5', '3', '4']) {
  const label = scale === '1' ? 'Standard' : scale === '2' ? 'High' : scale === '3' ? 'Print' : scale + 'x';
  tools.push(makeTool('pdf', 'pdf-to-jpg', 'pdf-to-jpg-' + scale.replace('.', '-') + 'x', 'PDF to JPG (' + label + ')',
    'Export each PDF page as a JPG at ' + scale + 'x resolution for quick sharing, previews or web uploads.',
    { file: PDF_FILE, action: 'Export JPG pages', fields: [
      select('scale', 'Resolution', scale, ['1', '1.5', '2', '2.5', '3', '4'].map((value) => ({ value, label: value + 'x' }))),
      range('quality', 'JPG quality', 90, 60, 100, 5, '%'),
    ] }));
  tools.push(makeTool('pdf', 'pdf-to-png', 'pdf-to-png-' + scale.replace('.', '-') + 'x', 'PDF to PNG (' + label + ')',
    'Render every PDF page as a lossless PNG at ' + scale + 'x resolution with crisp text and sharp edges.',
    { file: PDF_FILE, action: 'Export PNG pages', fields: [
      select('scale', 'Resolution', scale, ['1', '1.5', '2', '2.5', '3', '4'].map((value) => ({ value, label: value + 'x' }))),
    ] }));
}

for (const angle of ['90', '180', '270']) {
  tools.push(makeTool('pdf', 'rotate-pdf', 'rotate-pdf-' + angle, 'Rotate PDF ' + angle + ' Degrees',
    'Turn every page of a PDF ' + angle + ' degrees clockwise without changing the original file on disk.',
    { file: PDF_FILE, action: 'Rotate PDF', fields: [
      select('angle', 'Rotation', angle, [{ value: '90', label: '90 degrees clockwise' }, { value: '180', label: '180 degrees' }, { value: '270', label: '270 degrees clockwise' }]),
      text('pages', 'Pages to rotate', '', { placeholder: 'All pages', mono: true }),
    ] }));
}

for (const dpi of [100, 120, 150, 200]) {
  tools.push(makeTool('pdf', 'pdf-grayscale', 'pdf-grayscale-' + dpi + 'dpi', 'PDF Grayscale (' + dpi + ' DPI)',
    'Convert every page to grayscale at ' + dpi + ' DPI for cheaper, cleaner black-and-white printing.',
    { file: PDF_FILE, action: 'Convert to grayscale', fields: [range('dpi', 'Render resolution', dpi, 100, 240, 10, ' DPI')] }));
}

for (const trim of [8, 16, 24, 32, 40, 48, 56, 64, 72]) {
  tools.push(makeTool('pdf', 'crop-pdf', 'pdf-crop-' + trim + 'pt', 'Crop ' + trim + ' pt from PDF',
    'Trim ' + trim + ' points from every edge of a PDF to remove scanner borders or uneven margins.',
    { file: PDF_FILE, action: 'Crop PDF', fields: [
      number('top', 'Top', trim, { min: 0, step: 4, suffix: ' pt', half: true }),
      number('bottom', 'Bottom', trim, { min: 0, step: 4, suffix: ' pt', half: true }),
      number('left', 'Left', trim, { min: 0, step: 4, suffix: ' pt', half: true }),
      number('right', 'Right', trim, { min: 0, step: 4, suffix: ' pt', half: true }),
    ] }));
}

export const pdfPresetTools: PresetTool[] = tools;
export const pdfPresetAliases = aliases(tools);
