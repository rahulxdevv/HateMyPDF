/* Additional image pipelines for the expanded catalog. */
import type { RunContext, RunResult } from '../../../lib/tools/types';
import { decodeImage, resultFor, dimensions, canvasFromSource } from './image';
import { newCanvas, fileBase } from '../util';

const s = (value: unknown, fallback = ''): string => (value === undefined || value === null ? fallback : String(value));
const n = (value: unknown, fallback = 0): number => {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  return Number.isFinite(parsed) ? parsed : fallback;
};
const b = (value: unknown, fallback = false): boolean => (typeof value === 'boolean' ? value : value === 'true');
const clamp = (value: number, min = 0, max = 255): number => Math.min(max, Math.max(min, value));

function hexRgb(hex: string): [number, number, number] {
  const value = hex.replace('#', '');
  const full = value.length === 3 ? value.split('').map((char) => char + char).join('') : value.padEnd(6, '0').slice(0, 6);
  const parsed = Number.parseInt(full, 16);
  return [(parsed >> 16) & 255, (parsed >> 8) & 255, parsed & 255];
}

async function pixelEffect(
  ctx: RunContext,
  label: string,
  transform: (data: Uint8ClampedArray, index: number, x: number, y: number, width: number, height: number) => void,
): Promise<RunResult> {
  const file = ctx.files[0];
  if (!file) throw new Error('Choose an image first.');
  const source = await decodeImage(file);
  const canvas = canvasFromSource(source);
  const context = canvas.getContext('2d')!;
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  ctx.progress('Applying ' + label.toLowerCase());
  for (let y = 0; y < canvas.height; y += 1) {
    for (let x = 0; x < canvas.width; x += 1) {
      transform(image.data, (y * canvas.width + x) * 4, x, y, canvas.width, canvas.height);
    }
  }
  context.putImageData(image, 0, 0);
  return resultFor(file, canvas, 'image/png', 0.95, [dimensions(canvas)], label + ' applied locally.');
}

async function convolution(
  ctx: RunContext,
  kind: 'emboss' | 'edge' | 'sketch',
): Promise<RunResult> {
  const file = ctx.files[0];
  if (!file) throw new Error('Choose an image first.');
  const source = await decodeImage(file);
  const canvas = canvasFromSource(source);
  const context = canvas.getContext('2d')!;
  const original = context.getImageData(0, 0, canvas.width, canvas.height);
  const output = context.createImageData(canvas.width, canvas.height);
  const width = canvas.width;
  const height = canvas.height;
  const pixel = (x: number, y: number): number => {
    const cx = Math.min(width - 1, Math.max(0, x));
    const cy = Math.min(height - 1, Math.max(0, y));
    const i = (cy * width + cx) * 4;
    return original.data[i] * 0.299 + original.data[i + 1] * 0.587 + original.data[i + 2] * 0.114;
  };
  const strength = n(ctx.values.strength, 100) / 100;
  const cutoff = n(ctx.values.cutoff, 80);
  ctx.progress(kind === 'emboss' ? 'Raising surface detail' : kind === 'edge' ? 'Tracing edges' : 'Drawing pencil lines');
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const tl = pixel(x - 1, y - 1);
      const tc = pixel(x, y - 1);
      const tr = pixel(x + 1, y - 1);
      const ml = pixel(x - 1, y);
      const mr = pixel(x + 1, y);
      const bl = pixel(x - 1, y + 1);
      const bc = pixel(x, y + 1);
      const br = pixel(x + 1, y + 1);
      let value: number;
      if (kind === 'emboss') {
        value = 128 + (-2 * tl - ml - bl + mr + bc + 2 * br) * strength;
      } else {
        const gx = -tl - 2 * ml - bl + tr + 2 * mr + br;
        const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
        const magnitude = Math.sqrt(gx * gx + gy * gy);
        if (kind === 'edge') value = magnitude >= cutoff ? 0 : 255;
        else value = 255 - Math.min(255, magnitude * strength * 0.72);
      }
      const i = (y * width + x) * 4;
      output.data[i] = clamp(value);
      output.data[i + 1] = clamp(value);
      output.data[i + 2] = clamp(value);
      output.data[i + 3] = 255;
    }
  }
  context.putImageData(output, 0, 0);
  return resultFor(file, canvas, 'image/png', 0.95, [dimensions(canvas)], 'Processed with ' + kind + ' filter.');
}

export const imageExtraRunners: Record<string, (ctx: RunContext) => Promise<RunResult>> = {
  async 'photo-editor'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const source = await decodeImage(file);
    const rotate = ((Math.round(n(ctx.values.rotate, 0) / 90) * 90) % 360 + 360) % 360;
    const flip = b(ctx.values.flip);
    const turned = rotate === 90 || rotate === 270;
    const width = turned ? source.height : source.width;
    const height = turned ? source.width : source.height;
    const canvas = newCanvas(width, height);
    const context = canvas.getContext('2d')!;
    const format = s(ctx.values.format, 'jpg');
    const mime = format === 'png' ? 'image/png' : format === 'webp' ? 'image/webp' : 'image/jpeg';
    if (mime === 'image/jpeg') {
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, width, height);
    }
    context.save();
    context.translate(width / 2, height / 2);
    context.rotate(rotate * Math.PI / 180);
    if (flip) context.scale(-1, 1);
    context.filter = 'brightness(' + Math.max(0, n(ctx.values.brightness, 100)) + '%) contrast(' + Math.max(0, n(ctx.values.contrast, 100)) + '%) saturate(' + Math.max(0, n(ctx.values.saturation, 100)) + '%)';
    context.drawImage(source.canvas, -source.width / 2, -source.height / 2);
    context.restore();

    const warmth = n(ctx.values.warmth, 0);
    if (warmth !== 0) {
      const image = context.getImageData(0, 0, width, height);
      for (let i = 0; i < image.data.length; i += 4) {
        image.data[i] = clamp(image.data[i] + warmth * 1.2);
        image.data[i + 1] = clamp(image.data[i + 1] + warmth * 0.45);
        image.data[i + 2] = clamp(image.data[i + 2] - warmth * 1.2);
      }
      context.putImageData(image, 0, 0);
    }
    const quality = format === 'webp' ? n(ctx.values.qualityWebp, 88) : n(ctx.values.quality, 92);
    return resultFor(file, canvas, mime, quality / 100, [
      dimensions(canvas),
      { label: 'Rotation', value: rotate + ' degrees' },
    ], 'Adjustments are baked into the exported image.');
  },

  async 'contact-sheet'(ctx) {
    if (ctx.files.length < 2) throw new Error('Choose at least two images.');
    const columns = Math.round(Math.min(6, Math.max(1, n(ctx.values.columns, 3))));
    const size = Math.round(Math.min(800, Math.max(160, n(ctx.values.size, 320))));
    const gap = Math.round(Math.min(40, Math.max(0, n(ctx.values.gap, 12))));
    const labelHeight = 26;
    const rows = Math.ceil(ctx.files.length / columns);
    const canvas = newCanvas(columns * size + (columns + 1) * gap, rows * (size + labelHeight) + (rows + 1) * gap);
    const context = canvas.getContext('2d')!;
    context.fillStyle = s(ctx.values.background, '#111214');
    context.fillRect(0, 0, canvas.width, canvas.height);
    for (let index = 0; index < ctx.files.length; index += 1) {
      const file = ctx.files[index];
      ctx.progress('Placing image ' + (index + 1) + ' of ' + ctx.files.length);
      const source = await decodeImage(file);
      const col = index % columns;
      const row = Math.floor(index / columns);
      const cellX = gap + col * (size + gap);
      const cellY = gap + row * (size + labelHeight + gap);
      const ratio = Math.min(size / source.width, size / source.height);
      const drawWidth = Math.max(1, Math.round(source.width * ratio));
      const drawHeight = Math.max(1, Math.round(source.height * ratio));
      context.drawImage(source.canvas, cellX + (size - drawWidth) / 2, cellY + (size - drawHeight) / 2, drawWidth, drawHeight);
      context.fillStyle = '#a3a3a3';
      context.font = '12px sans-serif';
      const name = fileBase(file.name);
      context.fillText(name.length > 34 ? name.slice(0, 31) + '...' : name, cellX, cellY + size + 17);
    }
    return resultFor(ctx.files[0], canvas, 'image/png', 0.95, [
      dimensions(canvas),
      { label: 'Images', value: String(ctx.files.length) },
    ], 'A single grid image with each file name below its preview.');
  },

  async 'duotone-image'(ctx) {
    const dark = hexRgb(s(ctx.values.dark, '#0b3b2e'));
    const light = hexRgb(s(ctx.values.light, '#d9f99d'));
    return pixelEffect(ctx, 'Duotone', (data, i) => {
      const luma = (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) / 255;
      data[i] = dark[0] + (light[0] - dark[0]) * luma;
      data[i + 1] = dark[1] + (light[1] - dark[1]) * luma;
      data[i + 2] = dark[2] + (light[2] - dark[2]) * luma;
      data[i + 3] = 255;
    });
  },

  async 'posterize-image'(ctx) {
    const levels = Math.round(Math.min(16, Math.max(2, n(ctx.values.levels, 5))));
    return pixelEffect(ctx, 'Posterize', (data, i) => {
      for (let channel = 0; channel < 3; channel += 1) {
        data[i + channel] = Math.round(Math.round((data[i + channel] / 255) * (levels - 1)) / (levels - 1) * 255);
      }
    });
  },

  async 'threshold-image'(ctx) {
    const cutoff = Math.min(255, Math.max(0, n(ctx.values.cutoff, 128)));
    return pixelEffect(ctx, 'Threshold', (data, i) => {
      const luma = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
      const value = luma >= cutoff ? 255 : 0;
      data[i] = value;
      data[i + 1] = value;
      data[i + 2] = value;
      data[i + 3] = 255;
    });
  },

  'emboss-image': (ctx) => convolution(ctx, 'emboss'),
  'edge-detection': (ctx) => convolution(ctx, 'edge'),
  'sketch-image': (ctx) => convolution(ctx, 'sketch'),

  async 'halftone-generator'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const source = await decodeImage(file);
    const dot = Math.round(Math.min(14, Math.max(3, n(ctx.values.dot, 6))));
    const canvas = newCanvas(source.width, source.height);
    const context = canvas.getContext('2d')!;
    const sample = source.canvas.getContext('2d')!.getImageData(0, 0, source.width, source.height);
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#111214';
    ctx.progress('Building halftone dots');
    for (let y = 0; y < source.height; y += dot) {
      for (let x = 0; x < source.width; x += dot) {
        const sx = Math.min(source.width - 1, x + Math.floor(dot / 2));
        const sy = Math.min(source.height - 1, y + Math.floor(dot / 2));
        const i = (sy * source.width + sx) * 4;
        const luma = (sample.data[i] * 0.299 + sample.data[i + 1] * 0.587 + sample.data[i + 2] * 0.114) / 255;
        const radius = Math.max(0.3, (1 - luma) * dot * 0.62);
        context.beginPath();
        context.arc(x + dot / 2, y + dot / 2, radius, 0, Math.PI * 2);
        context.fill();
      }
    }
    return resultFor(file, canvas, 'image/png', 0.95, [dimensions(canvas), { label: 'Dot size', value: dot + ' px' }], 'Halftone dots are baked into the image.');
  },

  async 'vignette-effect'(ctx) {
    const strength = Math.min(1, Math.max(0.05, n(ctx.values.strength, 55) / 100));
    return pixelEffect(ctx, 'Vignette', (data, i, x, y, width, height) => {
      const dx = (x / width - 0.5) * 2;
      const dy = (y / height - 0.5) * 2;
      const distance = Math.sqrt(dx * dx + dy * dy) / Math.sqrt(2);
      const factor = 1 - strength * distance * distance;
      data[i] *= factor;
      data[i + 1] *= factor;
      data[i + 2] *= factor;
    });
  },

  async 'film-grain'(ctx) {
    const amount = Math.min(80, Math.max(1, n(ctx.values.amount, 20))) * 1.6;
    return pixelEffect(ctx, 'Film grain', (data, i) => {
      const noise = (Math.random() - 0.5) * amount;
      data[i] = clamp(data[i] + noise);
      data[i + 1] = clamp(data[i + 1] + noise);
      data[i + 2] = clamp(data[i + 2] + noise);
    });
  },

  async 'hue-shift'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const source = await decodeImage(file);
    const canvas = newCanvas(source.width, source.height);
    const context = canvas.getContext('2d')!;
    context.filter = 'hue-rotate(' + Math.round(n(ctx.values.degrees, 90)) + 'deg)';
    context.drawImage(source.canvas, 0, 0);
    return resultFor(file, canvas, 'image/png', 0.95, [dimensions(canvas), { label: 'Hue rotation', value: Math.round(n(ctx.values.degrees, 90)) + ' degrees' }], 'Only hue changes; lightness and saturation stay put.');
  },
};