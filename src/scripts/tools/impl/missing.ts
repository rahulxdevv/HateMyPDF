/* Additional image, PDF and generator pipelines for the expanded catalog. */
import type { RunContext, RunResult, Metric } from '../../../lib/tools/types';
import { decodeImage, dimensions } from './image';
import { newCanvas, fileBase, formatBytes, openPdf, pageTextLines } from '../util';

const s = (value: unknown, fallback = ''): string => (value === undefined || value === null ? fallback : String(value));
const n = (value: unknown, fallback = 0): number => {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  return Number.isFinite(parsed) ? parsed : fallback;
};
const b = (value: unknown, fallback = false): boolean => (value === undefined || value === null ? fallback : typeof value === 'boolean' ? value : value === 'true');
const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

function rgb(hex: string): [number, number, number] {
  const value = hex.replace('#', '');
  const full = value.length === 3 ? value.split('').map((char) => char + char).join('') : value.padEnd(6, '0').slice(0, 6);
  const parsed = Number.parseInt(full, 16);
  return [(parsed >> 16) & 255, (parsed >> 8) & 255, parsed & 255];
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The browser could not encode this image.'))), 'image/png');
  });
}

export const missingRunners: Record<string, (ctx: RunContext) => Promise<RunResult>> = {
  async 'image-to-gif'(ctx) {
    if (ctx.files.length < 2) throw new Error('Choose at least two images for the animation.');
    const width = Math.round(clamp(n(ctx.values.width, 640), 120, 1280));
    const delay = Math.round(clamp(n(ctx.values.delay, 250), 40, 2000));
    const loop = s(ctx.values.loop, 'forever') !== 'once';
    const background = s(ctx.values.background, '#0E0F10');
    const first = await decodeImage(ctx.files[0]);
    const height = Math.max(1, Math.round(width * first.height / first.width));
    const { GIFEncoder, quantize, applyPalette } = await import('gifenc');
    const gif = GIFEncoder();
    for (let index = 0; index < ctx.files.length; index += 1) {
      ctx.progress('Encoding frame ' + (index + 1) + ' of ' + ctx.files.length);
      const source = await decodeImage(ctx.files[index]);
      const canvas = newCanvas(width, height);
      const context = canvas.getContext('2d')!;
      context.fillStyle = background;
      context.fillRect(0, 0, width, height);
      const ratio = Math.max(width / source.width, height / source.height);
      const drawWidth = Math.round(source.width * ratio);
      const drawHeight = Math.round(source.height * ratio);
      context.drawImage(source.canvas, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
      const image = context.getImageData(0, 0, width, height);
      const palette = quantize(image.data, 256);
      const bitmap = applyPalette(image.data, palette);
      gif.writeFrame(bitmap, width, height, {
        palette,
        delay,
        ...(index === 0 ? { repeat: loop ? 0 : -1 } : {}),
      });
    }
    ctx.progress('Closing the animation');
    gif.finish();
    const bytes = gif.bytes();
    const blob = new Blob([bytes], { type: 'image/gif' });
    return {
      kind: 'file', blob, name: fileBase(ctx.files[0].name) + '-animation.gif', mime: 'image/gif', preview: 'image',
      label: 'Animated GIF',
      meta: [
        { label: 'Dimensions', value: width + ' x ' + height + ' px' },
        { label: 'Frames', value: String(ctx.files.length) },
        { label: 'Frame delay', value: delay + ' ms' },
        { label: 'Output size', value: formatBytes(blob.size) },
      ],
      note: 'The animation is generated locally. Images are centre-cropped to the first image ratio.',
    };
  },

  async 'screenshot-studio'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose a screenshot first.');
    const source = await decodeImage(file);
    const targetWidth = Math.min(1600, source.width);
    const targetHeight = Math.round(source.height * targetWidth / source.width);
    const style = s(ctx.values.style, 'browser');
    const padding = Math.round(clamp(n(ctx.values.padding, 48), 0, 160));
    const radius = Math.round(clamp(n(ctx.values.radius, 16), 0, 48));
    const background = s(ctx.values.background, '#0E0F10');
    const shadow = b(ctx.values.shadow, true);
    const bar = style === 'browser' ? 36 : style === 'mac' ? 30 : style === 'windows' ? 30 : 0;
    const width = targetWidth + padding * 2;
    const height = targetHeight + padding * 2 + bar;
    const canvas = newCanvas(width, height);
    const context = canvas.getContext('2d')!;
    context.fillStyle = background;
    context.fillRect(0, 0, width, height);
    const x = padding;
    const y = padding;
    const frameHeight = targetHeight + bar;
    if (shadow) {
      context.save();
      context.shadowColor = 'rgba(0, 0, 0, 0.4)';
      context.shadowBlur = 34;
      context.shadowOffsetY = 16;
      context.fillStyle = '#111214';
      roundRect(context, x, y, targetWidth, frameHeight, radius);
      context.fill();
      context.restore();
    }
    context.save();
    roundRect(context, x, y, targetWidth, frameHeight, radius);
    context.clip();
    context.fillStyle = '#111214';
    context.fillRect(x, y, targetWidth, frameHeight);
    if (bar) {
      context.fillStyle = '#181a1d';
      context.fillRect(x, y, targetWidth, bar);
      const dotY = y + bar / 2;
      if (style === 'windows') {
        context.fillStyle = '#3f4145';
        for (let index = 0; index < 3; index += 1) {
          context.fillRect(x + targetWidth - 28 - index * 14, dotY - 3, 8, 8);
        }
      } else {
        const colors = ['#ff5f57', '#febc2e', '#28c840'];
        for (let index = 0; index < 3; index += 1) {
          context.beginPath();
          context.fillStyle = colors[index];
          context.arc(x + 17 + index * 13, dotY, 4, 0, Math.PI * 2);
          context.fill();
        }
        if (style === 'browser') {
          context.fillStyle = 'rgba(255, 255, 255, 0.07)';
          roundRect(context, x + 62, y + 9, Math.max(40, targetWidth - 78), bar - 18, 5);
          context.fill();
        }
      }
    }
    context.drawImage(source.canvas, x, y + bar, targetWidth, targetHeight);
    context.restore();
    context.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    context.lineWidth = 1;
    roundRect(context, x + 0.5, y + 0.5, targetWidth - 1, frameHeight - 1, radius);
    context.stroke();
    const blob = await canvasBlob(canvas);
    return {
      kind: 'file', blob, name: fileBase(file.name) + '-mockup.png', mime: 'image/png', preview: 'image',
      label: 'Screenshot mockup',
      meta: [
        { label: 'Canvas', value: width + ' x ' + height + ' px' },
        { label: 'Frame', value: style },
        { label: 'Output size', value: formatBytes(blob.size) },
      ],
      note: 'The frame is drawn around the screenshot locally. Adjust padding and radius to fit the layout.',
    };
  },

  async 'remove-background'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const source = await decodeImage(file);
    const canvas = newCanvas(source.width, source.height);
    const context = canvas.getContext('2d')!;
    context.drawImage(source.canvas, 0, 0);
    const target = rgb(s(ctx.values.color, '#ffffff'));
    const tolerance = clamp(n(ctx.values.tolerance, 32), 0, 150);
    const softness = clamp(n(ctx.values.softness, 12), 0, 80);
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    ctx.progress('Removing the background colour');
    for (let i = 0; i < image.data.length; i += 4) {
      const red = image.data[i];
      const green = image.data[i + 1];
      const blue = image.data[i + 2];
      const distance = Math.sqrt((red - target[0]) ** 2 + (green - target[1]) ** 2 + (blue - target[2]) ** 2);
      if (distance <= tolerance) {
        image.data[i + 3] = 0;
      } else if (softness > 0 && distance < tolerance + softness) {
        image.data[i + 3] = Math.round(image.data[i + 3] * (distance - tolerance) / softness);
      }
    }
    context.putImageData(image, 0, 0);
    const blob = await canvasBlob(canvas);
    return {
      kind: 'file', blob, name: fileBase(file.name) + '-no-background.png', mime: 'image/png', preview: 'image',
      label: 'Transparent PNG',
      meta: [
        dimensions(canvas),
        { label: 'Target colour', value: s(ctx.values.color, '#ffffff') },
        { label: 'Tolerance', value: String(tolerance) },
        { label: 'Output size', value: formatBytes(blob.size) },
      ],
      note: 'Best for flat, single-colour backgrounds. Soft edges and shadows may need a lower tolerance.',
    };
  },

  async 'image-metadata'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const source = await decodeImage(file);
    const rows: (string | number)[][] = [
      ['File name', file.name],
      ['File type', file.type || 'Unknown'],
      ['File size', formatBytes(file.size)],
      ['Dimensions', source.width + ' x ' + source.height + ' px'],
      ['Aspect ratio', (source.width / source.height).toFixed(3) + ':1'],
      ['Last modified', new Date(file.lastModified).toISOString()],
      ['Pixel count', String(source.width * source.height)],
    ];
    let exif: Record<string, unknown> | null = null;
    try {
      const exifr: any = await import('exifr');
      exif = await exifr.parse(file, { tiff: true, exif: true, gps: true, iptc: true, xmp: true, jfif: true, icc: false });
    } catch {
      exif = null;
    }
    const formatValue = (value: unknown): string => {
      if (value === null || value === undefined) return '';
      if (value instanceof Date) return value.toISOString();
      if (Array.isArray(value)) return value.slice(0, 12).map(formatValue).join(', ');
      if (typeof value === 'object') {
        try { return JSON.stringify(value).slice(0, 220); } catch { return '[object]'; }
      }
      return String(value);
    };
    if (exif) {
      for (const [key, value] of Object.entries(exif)) {
        if (value === null || value === undefined) continue;
        if (typeof value === 'object' && !(value instanceof Date) && !Array.isArray(value)) {
          for (const [nestedKey, nestedValue] of Object.entries(value as Record<string, unknown>)) {
            rows.push([key + '.' + nestedKey, formatValue(nestedValue)]);
          }
        } else {
          rows.push([key, formatValue(value)]);
        }
      }
    }
    return {
      kind: 'table', columns: ['Property', 'Value'], rows, label: 'Image metadata',
      meta: [
        { label: 'Dimensions', value: source.width + ' x ' + source.height + ' px' },
        { label: 'Fields', value: String(rows.length) },
        { label: 'EXIF', value: exif ? 'Found' : 'None' },
      ],
      note: exif ? 'Metadata is read in the browser and never uploaded.' : 'No readable EXIF block was found. Basic file details are shown.',
    };
  },

  async 'image-color-blindness'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const source = await decodeImage(file);
    const canvas = newCanvas(source.width, source.height);
    const context = canvas.getContext('2d')!;
    context.drawImage(source.canvas, 0, 0);
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    const type = s(ctx.values.type, 'deuteranopia');
    const matrices: Record<string, number[]> = {
      protanopia: [0.567, 0.433, 0, 0.558, 0.442, 0, 0, 0.242, 0.758],
      deuteranopia: [0.625, 0.375, 0, 0.7, 0.3, 0, 0, 0.3, 0.7],
      tritanopia: [0.95, 0.05, 0, 0, 0.433, 0.567, 0, 0.475, 0.525],
      achromatopsia: [0.299, 0.587, 0.114, 0.299, 0.587, 0.114, 0.299, 0.587, 0.114],
    };
    const matrix = matrices[type] || matrices.deuteranopia;
    ctx.progress('Simulating colour vision');
    for (let i = 0; i < image.data.length; i += 4) {
      const red = image.data[i];
      const green = image.data[i + 1];
      const blue = image.data[i + 2];
      image.data[i] = clamp(red * matrix[0] + green * matrix[1] + blue * matrix[2], 0, 255);
      image.data[i + 1] = clamp(red * matrix[3] + green * matrix[4] + blue * matrix[5], 0, 255);
      image.data[i + 2] = clamp(red * matrix[6] + green * matrix[7] + blue * matrix[8], 0, 255);
    }
    context.putImageData(image, 0, 0);
    const blob = await canvasBlob(canvas);
    return {
      kind: 'file', blob, name: fileBase(file.name) + '-' + type + '.png', mime: 'image/png', preview: 'image',
      label: 'Colour vision simulation',
      meta: [dimensions(canvas), { label: 'Simulation', value: type }, { label: 'Output size', value: formatBytes(blob.size) }],
      note: 'This is a simulation for previewing colour contrast, not a medical assessment.',
    };
  },

  async 'pdf-compare'(ctx) {
    if (ctx.files.length < 2) throw new Error('Choose two PDF files to compare.');
    const docs = await Promise.all(ctx.files.slice(0, 2).map((file) => openPdf(file)));
    const perPage: string[][] = [];
    for (let index = 0; index < docs.length; index += 1) {
      const pages: string[] = [];
      for (let page = 1; page <= docs[index].numPages; page += 1) {
        const lines = await pageTextLines(await docs[index].getPage(page));
        pages.push(lines.map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n'));
      }
      perPage.push(pages);
    }
    const linesA = perPage[0].flatMap((text, page) => text.split('\n').filter(Boolean).map((line) => ({ page: page + 1, line })));
    const linesB = perPage[1].flatMap((text, page) => text.split('\n').filter(Boolean).map((line) => ({ page: page + 1, line })));
    const count = (rows: { line: string }[]): Map<string, number> => {
      const map = new Map<string, number>();
      for (const row of rows) map.set(row.line, (map.get(row.line) || 0) + 1);
      return map;
    };
    const countsA = count(linesA);
    const countsB = count(linesB);
    const rows: (string | number)[][] = [];
    for (const row of linesA) {
      const remaining = countsB.get(row.line) || 0;
      if (remaining === 0) rows.push(['Removed', row.page, row.line]);
      else countsB.set(row.line, remaining - 1);
    }
    for (const row of linesB) {
      const remaining = countsA.get(row.line) || 0;
      if (remaining === 0) rows.push(['Added', row.page, row.line]);
      else countsA.set(row.line, remaining - 1);
    }
    if (!rows.length) {
      return {
        kind: 'text', text: 'The two PDFs contain the same extractable text.', label: 'PDF comparison',
        meta: [
          { label: 'Pages', value: perPage[0].length + ' / ' + perPage[1].length },
          { label: 'Lines', value: linesA.length + ' / ' + linesB.length },
        ],
        note: 'Comparing text only. Images, fonts and layout are not evaluated.',
      };
    }
    return {
      kind: 'table', columns: ['Change', 'Page', 'Text'], rows: rows.slice(0, 200), label: 'PDF text comparison',
      meta: [
        { label: 'Pages', value: perPage[0].length + ' / ' + perPage[1].length },
        { label: 'Lines', value: linesA.length + ' / ' + linesB.length },
        { label: 'Changes', value: String(rows.length) },
      ],
      note: rows.length > 200 ? 'Showing the first 200 differences.' : 'Compares extractable text only. Images, fonts and layout are not evaluated.',
    };
  },

  async 'text-favicon'(ctx) {
    const text = s(ctx.values.text, 'H').trim().slice(0, 3) || 'H';
    const size = Math.round(clamp(n(ctx.values.size, 512), 64, 1024));
    const background = s(ctx.values.background, '#0E0F10');
    const color = s(ctx.values.color, '#22c55e');
    const shape = s(ctx.values.shape, 'rounded');
    const canvas = newCanvas(size, size);
    const context = canvas.getContext('2d')!;
    context.clearRect(0, 0, size, size);
    context.fillStyle = background;
    context.beginPath();
    if (shape === 'circle') context.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    else if (shape === 'rounded') roundRect(context, 0, 0, size, size, size * 0.22);
    else context.rect(0, 0, size, size);
    context.fill();
    context.fillStyle = color;
    context.font = '700 ' + Math.round(size * (text.length > 1 ? 0.38 : 0.52)) + 'px Geist, Arial, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(text, size / 2, size / 2 + size * 0.02);
    const blob = await canvasBlob(canvas);
    return {
      kind: 'file', blob, name: 'favicon-' + size + '.png', mime: 'image/png', preview: 'image',
      label: 'Text favicon',
      meta: [{ label: 'Size', value: size + ' x ' + size + ' px' }, { label: 'Output size', value: formatBytes(blob.size) }],
      note: 'A single PNG. Use the favicon generator if you need the full icon set.',
    };
  },
};
