/* Image pipelines: decode, transform, encode, all in the browser. */
import type { Metric, RunContext, RunResult } from '../../../lib/tools/types';
import { imagePresetAliases } from '../../../data/tools/generated/image';
import {
  blobToDataUrl, canvasToBlob, dataUrlToBlob, fileBase, fileExt, formatBytes,
  imageFromBlob, newCanvas, outputName, parseNumber, safeName,
} from '../util';

const s = (value: unknown, fallback = ''): string => (value === undefined || value === null ? fallback : String(value));
const n = (value: unknown, fallback = 0): number => {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  return Number.isFinite(parsed) ? parsed : fallback;
};
const b = (value: unknown, fallback = false): boolean => (typeof value === 'boolean' ? value : value === 'true' ? true : value === 'false' ? false : fallback);
const q = (value: unknown, fallback = 90): number => Math.min(1, Math.max(0.3, n(value, fallback) / 100));

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/avif': 'avif', 'image/gif': 'gif', 'image/bmp': 'bmp' };
const extFor = (mime: string): string => EXT[mime] || 'png';

function withExt(name: string, extension: string, suffix = ''): string {
  return safeName(fileBase(name), 'image') + suffix + '.' + extension;
}

function isHeic(file: File): boolean {
  return /heic|heif/i.test(file.type) || /\.(heic|heif)$/i.test(file.name);
}
function isTiff(file: File): boolean {
  return /tiff/i.test(file.type) || /\.(tif|tiff)$/i.test(file.name);
}
function isSvg(file: File): boolean {
  return /svg/i.test(file.type) || /\.svg$/i.test(file.name);
}

async function svgIntrinsicSize(text: string): Promise<{ width: number; height: number }> {
  const tag = /<svg\b[^>]*>/i.exec(text)?.[0] || '';
  const width = /\bwidth="([\d.]+)(?:px)?"/i.exec(tag)?.[1];
  const height = /\bheight="([\d.]+)(?:px)?"/i.exec(tag)?.[1];
  if (width && height) return { width: Number(width) || 1024, height: Number(height) || 1024 };
  const viewBox = /viewBox="([^"]+)"/i.exec(tag)?.[1]?.split(/[\s,]+/).map(Number);
  if (viewBox && viewBox.length === 4 && viewBox[2] > 0 && viewBox[3] > 0) return { width: viewBox[2], height: viewBox[3] };
  return { width: 1024, height: 1024 };
}

async function heicToPng(file: File): Promise<Blob> {
  try {
    const heic2any = (await import('heic2any')).default as any;
    const result = await heic2any({ blob: file, toType: 'image/png', quality: 0.94 });
    return Array.isArray(result) ? result[0] : result;
  } catch {
    throw new Error('This HEIC file could not be decoded. Try a different photo or convert it on your phone first.');
  }
}

async function tiffToCanvas(file: File): Promise<HTMLCanvasElement> {
  const UTIF = await import('utif');
  const buffer = await file.arrayBuffer();
  const pages = UTIF.decode(buffer);
  if (!pages.length) throw new Error('This TIFF file has no readable image pages.');
  UTIF.decodeImage(buffer, pages[0]);
  const rgba = UTIF.toRGBA8(pages[0]);
  const width = pages[0].width;
  const height = pages[0].height;
  const canvas = newCanvas(width, height);
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(width, height);
  image.data.set(new Uint8ClampedArray(rgba));
  ctx.putImageData(image, 0, 0);
  return canvas;
}

export interface DecodedImage {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  source: string;
}

export async function decodeImage(file: File, scale = 1, background = ''): Promise<DecodedImage> {
  if (isTiff(file)) {
    const canvas = await tiffToCanvas(file);
    return { canvas, width: canvas.width, height: canvas.height, source: 'TIFF' };
  }
  let blob: Blob = file;
  let source = 'bitmap';
  if (isHeic(file)) {
    blob = await heicToPng(file);
    source = 'HEIC';
  }
  if (isSvg(file)) {
    const text = await file.text();
    const intrinsic = await svgIntrinsicSize(text);
    const ratio = intrinsic.width / intrinsic.height || 1;
    const targetWidth = Math.round(Math.min(4096, Math.max(16, intrinsic.width * Math.max(0.1, scale))));
    const targetHeight = Math.round(targetWidth / ratio);
    const image = await imageFromBlob(new Blob([text], { type: 'image/svg+xml' }));
    const canvas = newCanvas(targetWidth, targetHeight);
    const ctx = canvas.getContext('2d')!;
    if (background) {
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { canvas, width: canvas.width, height: canvas.height, source: 'SVG' };
  }
  const image = await imageFromBlob(blob);
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (!width || !height) throw new Error('This image has no readable dimensions.');
  const canvas = newCanvas(width * scale, height * scale);
  const ctx = canvas.getContext('2d')!;
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return { canvas, width: canvas.width, height: canvas.height, source };
}

async function encode(canvas: HTMLCanvasElement, mime: string, quality = 0.92): Promise<Blob> {
  const blob = await canvasToBlob(canvas, mime, quality);
  if (blob.type && blob.type !== mime) throw new Error('Your browser cannot export ' + (EXT[mime] || mime).toUpperCase() + ' from a canvas. Choose PNG, JPG or WebP.');
  return blob;
}

export async function resultFor(
  file: File,
  canvas: HTMLCanvasElement,
  mime: string,
  quality: number,
  meta: Metric[],
  note?: string,
  suffix = '',
): Promise<RunResult> {
  const blob = await encode(canvas, mime, quality);
  const metrics: Metric[] = [
    ...meta,
    { label: 'Output size', value: formatBytes(blob.size) },
    { label: 'Original size', value: formatBytes(file.size) },
  ];
  return {
    kind: 'file', blob, name: withExt(file.name, extFor(mime), suffix), preview: 'image',
    meta: metrics, note,
  };
}

export function dimensions(canvas: HTMLCanvasElement): Metric {
  return { label: 'Dimensions', value: canvas.width + ' x ' + canvas.height + ' px' };
}

export function canvasFromSource(source: DecodedImage, width = source.width, height = source.height, background = ''): HTMLCanvasElement {
  const canvas = newCanvas(width, height);
  const ctx = canvas.getContext('2d')!;
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(source.canvas, 0, 0, width, height);
  return canvas;
}

export function hexToRgba(hex: string, alpha = 1): string {
  const value = String(hex || '#000000').replace('#', '');
  const full = value.length === 3 ? value.split('').map((c) => c + c).join('') : value.padEnd(6, '0').slice(0, 6);
  const number = Number.parseInt(full, 16);
  return 'rgba(' + ((number >> 16) & 255) + ',' + ((number >> 8) & 255) + ',' + (number & 255) + ',' + alpha + ')';
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, size: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? line + ' ' + word : word;
    if (ctx.measureText(candidate).width <= maxWidth || !line) line = candidate;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function convertRunner(mime: string) {
  return async (ctx: RunContext): Promise<RunResult> => {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    ctx.progress('Decoding image');
    const background = mime === 'image/jpeg' ? s(ctx.values.background, '#ffffff') : s(ctx.values.background) || '';
    const source = await decodeImage(file, 1, background);
    ctx.progress('Encoding ' + extFor(mime).toUpperCase());
    return resultFor(file, source.canvas, mime, q(ctx.values.quality), [dimensions(source.canvas)], undefined);
  };
}

const svgRunner = (mime: string) => async (ctx: RunContext): Promise<RunResult> => {
  const file = ctx.files[0];
  if (!file) throw new Error('Choose an SVG file first.');
  const scale = Math.max(1, Math.min(4, n(ctx.values.scale, 2)));
  const background = mime === 'image/jpeg' ? s(ctx.values.background, '#ffffff') : s(ctx.values.background) || '';
  ctx.progress('Rasterising vector artwork at ' + scale + 'x');
  const source = await decodeImage(file, scale, background);
  return resultFor(file, source.canvas, mime, q(ctx.values.quality), [dimensions(source.canvas), { label: 'Scale', value: scale + 'x' }]);
};

export const imageRunners: Record<string, (ctx: RunContext) => Promise<RunResult>> = {
  'jpg-to-png': convertRunner('image/png'),
  'png-to-jpg': convertRunner('image/jpeg'),
  'webp-to-png': convertRunner('image/png'),
  'webp-to-jpg': convertRunner('image/jpeg'),
  'avif-to-png': convertRunner('image/png'),
  'avif-to-jpg': convertRunner('image/jpeg'),
  'bmp-to-png': convertRunner('image/png'),
  'tiff-to-jpg': convertRunner('image/jpeg'),
  'heic-to-jpg': convertRunner('image/jpeg'),
  'svg-to-png': svgRunner('image/png'),
  'svg-to-jpg': svgRunner('image/jpeg'),
  'png-to-webp': convertRunner('image/webp'),
  'jpg-to-webp': convertRunner('image/webp'),
  'png-to-avif': convertRunner('image/avif'),
  'gif-to-png': convertRunner('image/png'),

  async 'image-converter'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const mime = s(ctx.values.format, 'image/png');
    const background = mime === 'image/jpeg' ? s(ctx.values.background, '#ffffff') : s(ctx.values.background) || '';
    const source = await decodeImage(file, 1, background);
    return resultFor(file, source.canvas, mime, q(ctx.values.quality), [dimensions(source.canvas)]);
  },

  async 'resize-image'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const source = await decodeImage(file);
    const keep = b(ctx.values.keepAspect, true);
    const percent = n(ctx.values.percent, 100);
    const requestedWidth = Math.max(0, Math.round(n(ctx.values.width, 0)));
    const requestedHeight = Math.max(0, Math.round(n(ctx.values.height, 0)));
    let width = Math.max(1, requestedWidth);
    let height = Math.max(1, requestedHeight);
    if (percent !== 100) {
      width = Math.max(1, Math.round(source.width * percent / 100));
      height = Math.max(1, Math.round(source.height * percent / 100));
    } else if (!requestedWidth && !requestedHeight) {
      throw new Error('Enter a width, a height or a scale percentage.');
    } else if (keep) {
      if (requestedWidth && requestedHeight) {
        const ratio = Math.min(requestedWidth / source.width, requestedHeight / source.height);
        width = Math.max(1, Math.round(source.width * ratio));
        height = Math.max(1, Math.round(source.height * ratio));
      } else if (!requestedWidth) {
        width = Math.max(1, Math.round(source.width * (requestedHeight / source.height)));
      } else {
        height = Math.max(1, Math.round(source.height * (requestedWidth / source.width)));
      }
    } else if (!requestedWidth || !requestedHeight) {
      throw new Error('Enter both width and height, or turn on Keep aspect ratio.');
    }
    if (width > 12000 || height > 12000) throw new Error('That output would exceed 12000 px on one side. Choose a smaller size.');
    ctx.progress('Resizing to ' + width + ' x ' + height);
    const mime = s(ctx.values.format, 'image/png');
    const background = mime === 'image/jpeg' ? '#ffffff' : '';
    const canvas = canvasFromSource(source, width, height, background);
    return resultFor(file, canvas, mime, q(ctx.values.quality), [
      { label: 'Original', value: source.width + ' x ' + source.height + ' px' },
      dimensions(canvas),
    ]);
  },

  async 'crop-image'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const source = await decodeImage(file);
    const aspect = s(ctx.values.aspect, 'free');
    let x = Math.max(0, Math.round(n(ctx.values.x, 0)));
    let y = Math.max(0, Math.round(n(ctx.values.y, 0)));
    let width = Math.round(n(ctx.values.width, source.width));
    let height = Math.round(n(ctx.values.height, source.height));
    if (aspect !== 'free') {
      const [aw, ah] = aspect.split(':').map(Number);
      const ratio = aw / ah;
      if (source.width / source.height > ratio) {
        height = source.height;
        width = Math.round(height * ratio);
        x = Math.round((source.width - width) / 2);
        y = 0;
      } else {
        width = source.width;
        height = Math.round(width / ratio);
        x = 0;
        y = Math.round((source.height - height) / 2);
      }
    }
    x = Math.min(x, source.width - 4);
    y = Math.min(y, source.height - 4);
    width = Math.max(4, Math.min(width, source.width - x));
    height = Math.max(4, Math.min(height, source.height - y));
    const canvas = newCanvas(width, height);
    canvas.getContext('2d')!.drawImage(source.canvas, x, y, width, height, 0, 0, width, height);
    return resultFor(file, canvas, 'image/png', 0.95, [
      { label: 'Crop area', value: width + ' x ' + height + ' px' },
      { label: 'Offset', value: x + ', ' + y },
    ]);
  },

  async 'image-compressor'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const source = await decodeImage(file);
    const maxSide = Math.round(n(ctx.values.maxSide, 0));
    let width = source.width;
    let height = source.height;
    if (maxSide > 0 && Math.max(width, height) > maxSide) {
      const scale = maxSide / Math.max(width, height);
      width = Math.round(width * scale);
      height = Math.round(height * scale);
    }
    const mime = s(ctx.values.format, 'image/webp');
    const canvas = canvasFromSource(source, width, height, mime === 'image/jpeg' ? '#ffffff' : '');
    const blob = await encode(canvas, mime, q(ctx.values.quality, 80));
    const saved = file.size - blob.size;
    return {
      kind: 'file', blob, name: withExt(file.name, extFor(mime), '-compressed'), preview: 'image',
      meta: [
        { label: 'Original size', value: formatBytes(file.size) },
        { label: 'New size', value: formatBytes(blob.size) },
        { label: saved > 0 ? 'Saved' : 'Change', value: (saved > 0 ? formatBytes(saved) + ' (' + Math.round((saved / file.size) * 100) + '%)' : '+' + formatBytes(Math.abs(saved))) },
        dimensions(canvas),
      ],
      note: saved <= 0 ? 'This image was already efficient at these settings. Lower the quality or choose WebP for a smaller file.' : undefined,
    };
  },

  async 'image-rotate'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const source = await decodeImage(file);
    const angle = (n(ctx.values.angle, 90) % 360 + 360) % 360;
    const radians = (angle * Math.PI) / 180;
    const width = Math.abs(source.width * Math.cos(radians)) + Math.abs(source.height * Math.sin(radians));
    const height = Math.abs(source.width * Math.sin(radians)) + Math.abs(source.height * Math.cos(radians));
    const canvas = newCanvas(width, height);
    const context = canvas.getContext('2d')!;
    context.fillStyle = s(ctx.values.background, '#ffffff');
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.translate(canvas.width / 2, canvas.height / 2);
    context.rotate(radians);
    context.drawImage(source.canvas, -source.width / 2, -source.height / 2);
    return resultFor(file, canvas, 'image/png', 0.95, [dimensions(canvas), { label: 'Rotation', value: angle + ' degrees' }]);
  },

  async 'flip-image'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const source = await decodeImage(file);
    const direction = s(ctx.values.direction, 'horizontal');
    const canvas = newCanvas(source.width, source.height);
    const context = canvas.getContext('2d')!;
    context.translate(direction === 'vertical' ? 0 : canvas.width, direction === 'vertical' ? canvas.height : 0);
    context.scale(direction === 'vertical' ? 1 : -1, direction === 'vertical' ? -1 : 1);
    context.drawImage(source.canvas, 0, 0);
    return resultFor(file, canvas, 'image/png', 0.95, [dimensions(canvas), { label: 'Direction', value: direction }]);
  },

  async 'grayscale-image'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const source = await decodeImage(file);
    const canvas = newCanvas(source.width, source.height);
    const context = canvas.getContext('2d')!;
    context.drawImage(source.canvas, 0, 0);
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < image.data.length; i += 4) {
      const value = 0.299 * image.data[i] + 0.587 * image.data[i + 1] + 0.114 * image.data[i + 2];
      image.data[i] = value;
      image.data[i + 1] = value;
      image.data[i + 2] = value;
    }
    context.putImageData(image, 0, 0);
    return resultFor(file, canvas, 'image/png', 0.95, [dimensions(canvas)]);
  },

  async 'sepia-filter'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const source = await decodeImage(file);
    const canvas = newCanvas(source.width, source.height);
    const context = canvas.getContext('2d')!;
    context.drawImage(source.canvas, 0, 0);
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < image.data.length; i += 4) {
      const r = image.data[i];
      const g = image.data[i + 1];
      const bl = image.data[i + 2];
      image.data[i] = Math.min(255, 0.393 * r + 0.769 * g + 0.189 * bl);
      image.data[i + 1] = Math.min(255, 0.349 * r + 0.686 * g + 0.168 * bl);
      image.data[i + 2] = Math.min(255, 0.272 * r + 0.534 * g + 0.131 * bl);
    }
    context.putImageData(image, 0, 0);
    return resultFor(file, canvas, 'image/png', 0.95, [dimensions(canvas)]);
  },

  async 'invert-image'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const source = await decodeImage(file);
    const canvas = newCanvas(source.width, source.height);
    const context = canvas.getContext('2d')!;
    context.drawImage(source.canvas, 0, 0);
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < image.data.length; i += 4) {
      image.data[i] = 255 - image.data[i];
      image.data[i + 1] = 255 - image.data[i + 1];
      image.data[i + 2] = 255 - image.data[i + 2];
    }
    context.putImageData(image, 0, 0);
    return resultFor(file, canvas, 'image/png', 0.95, [dimensions(canvas)]);
  },

  async 'blur-image'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const source = await decodeImage(file);
    const radius = Math.max(1, n(ctx.values.radius, 6));
    const canvas = newCanvas(source.width, source.height);
    const context = canvas.getContext('2d')!;
    context.filter = 'blur(' + radius + 'px)';
    context.drawImage(source.canvas, 0, 0);
    context.filter = 'none';
    return resultFor(file, canvas, 'image/png', 0.95, [dimensions(canvas), { label: 'Blur radius', value: radius + ' px' }]);
  },

  async 'sharpen-image'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const source = await decodeImage(file);
    const amount = Math.max(0.1, n(ctx.values.amount, 60) / 100);
    const canvas = newCanvas(source.width, source.height);
    const context = canvas.getContext('2d')!;
    context.drawImage(source.canvas, 0, 0);
    const original = context.getImageData(0, 0, canvas.width, canvas.height);
    const blurCanvas = newCanvas(canvas.width, canvas.height);
    const blurContext = blurCanvas.getContext('2d')!;
    blurContext.filter = 'blur(1.5px)';
    blurContext.drawImage(canvas, 0, 0);
    const blurred = blurContext.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < original.data.length; i += 4) {
      for (let channel = 0; channel < 3; channel += 1) {
        const value = original.data[i + channel] + amount * (original.data[i + channel] - blurred.data[i + channel]);
        original.data[i + channel] = Math.max(0, Math.min(255, value));
      }
    }
    context.putImageData(original, 0, 0);
    return resultFor(file, canvas, 'image/png', 0.95, [dimensions(canvas), { label: 'Amount', value: Math.round(amount * 100) + '%' }]);
  },

  async 'pixelate-image'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const source = await decodeImage(file);
    const block = Math.max(2, n(ctx.values.size, 12));
    const small = newCanvas(Math.max(1, Math.floor(source.width / block)), Math.max(1, Math.floor(source.height / block)));
    const smallContext = small.getContext('2d')!;
    smallContext.drawImage(source.canvas, 0, 0, small.width, small.height);
    const canvas = newCanvas(source.width, source.height);
    const context = canvas.getContext('2d')!;
    context.imageSmoothingEnabled = false;
    context.drawImage(small, 0, 0, canvas.width, canvas.height);
    return resultFor(file, canvas, 'image/png', 0.95, [dimensions(canvas), { label: 'Block size', value: block + ' px' }]);
  },

  async 'rounded-corners'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const source = await decodeImage(file);
    const radius = Math.min(50, Math.max(0, n(ctx.values.radius, 16))) / 100 * Math.min(source.width, source.height);
    const canvas = newCanvas(source.width, source.height);
    const context = canvas.getContext('2d')!;
    context.fillStyle = s(ctx.values.background, '#ffffff');
    context.beginPath();
    context.roundRect(0, 0, canvas.width, canvas.height, radius);
    context.fill();
    context.save();
    context.beginPath();
    context.roundRect(0, 0, canvas.width, canvas.height, radius);
    context.clip();
    context.drawImage(source.canvas, 0, 0);
    context.restore();
    return resultFor(file, canvas, 'image/png', 0.95, [dimensions(canvas), { label: 'Radius', value: Math.round(radius) + ' px' }]);
  },

  async 'circle-crop'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const source = await decodeImage(file);
    const size = Math.min(source.width, source.height);
    const canvas = newCanvas(size, size);
    const context = canvas.getContext('2d')!;
    context.beginPath();
    context.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    context.closePath();
    context.fillStyle = s(ctx.values.background, '#ffffff');
    context.fill();
    context.clip();
    context.drawImage(source.canvas, (source.width - size) / 2, (source.height - size) / 2, size, size, 0, 0, size, size);
    return resultFor(file, canvas, 'image/png', 0.95, [dimensions(canvas)], 'The area outside the circle stays transparent in the PNG.');
  },

  async 'image-border'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const source = await decodeImage(file);
    const width = Math.max(1, Math.round(n(ctx.values.width, 8)));
    const outer = newCanvas(source.width + width * 2, source.height + width * 2);
    const context = outer.getContext('2d')!;
    const radius = Math.min(50, Math.max(0, n(ctx.values.radius, 0))) / 100 * Math.min(outer.width, outer.height);
    context.fillStyle = s(ctx.values.color, '#22c55e');
    context.beginPath();
    context.roundRect(0, 0, outer.width, outer.height, radius);
    context.fill();
    context.save();
    context.beginPath();
    context.roundRect(width, width, source.width, source.height, Math.max(0, radius - width));
    context.clip();
    context.drawImage(source.canvas, width, width);
    context.restore();
    return resultFor(file, outer, 'image/png', 0.95, [dimensions(outer), { label: 'Border', value: width + ' px' }]);
  },

  async 'watermark-image'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const source = await decodeImage(file);
    const text = s(ctx.values.text, 'HateMyPDF');
    const size = Math.max(8, n(ctx.values.size, 48));
    const opacity = Math.min(0.9, Math.max(0.03, n(ctx.values.opacity, 30) / 100));
    const angle = (n(ctx.values.angle, -25) * Math.PI) / 180;
    const canvas = newCanvas(source.width, source.height);
    const context = canvas.getContext('2d')!;
    context.drawImage(source.canvas, 0, 0);
    context.font = '600 ' + size + 'px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    context.fillStyle = hexToRgba(s(ctx.values.color, '#ffffff'), opacity);
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.rotate(0);
    if (b(ctx.values.tile, true)) {
      const metrics = context.measureText(text);
      const stepX = metrics.width + size * 2;
      const stepY = size * 3;
      context.save();
      context.translate(canvas.width / 2, canvas.height / 2);
      context.rotate(angle);
      for (let y = -canvas.height; y < canvas.height; y += stepY) {
        for (let x = -canvas.width; x < canvas.width; x += stepX) context.fillText(text, x, y);
      }
      context.restore();
    } else {
      context.save();
      context.translate(canvas.width / 2, canvas.height / 2);
      context.rotate(angle);
      context.fillText(text, 0, 0);
      context.restore();
    }
    return resultFor(file, canvas, 'image/png', 0.95, [dimensions(canvas), { label: 'Watermark', value: text }]);
  },

  async 'add-text-to-image'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const source = await decodeImage(file);
    const text = s(ctx.values.text);
    if (!text.trim()) throw new Error('Type the text you want to add.');
    const size = Math.max(8, n(ctx.values.size, 42));
    const canvas = newCanvas(source.width, source.height);
    const context = canvas.getContext('2d')!;
    context.drawImage(source.canvas, 0, 0);
    context.font = '700 ' + size + 'px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    const lines = text.split(/\n/).flatMap((line) => fitText(context, line, canvas.width * 0.9, size));
    const total = lines.length * size * 1.25;
    const position = s(ctx.values.position, 'bottom');
    const centerY = position === 'top' ? size * 1.2 + total / 2 : position === 'center' ? canvas.height / 2 : canvas.height - size * 1.2 - total / 2;
    if (b(ctx.values.box, true)) {
      const widest = Math.max(...lines.map((line) => context.measureText(line).width));
      context.fillStyle = 'rgba(14,15,16,0.62)';
      context.fillRect(canvas.width / 2 - widest / 2 - 20, centerY - total / 2 - 16, widest + 40, total + 32);
    }
    context.fillStyle = s(ctx.values.color, '#ffffff');
    lines.forEach((line, index) => context.fillText(line, canvas.width / 2, centerY - total / 2 + size * 0.7 + index * size * 1.25));
    return resultFor(file, canvas, 'image/png', 0.95, [dimensions(canvas)]);
  },

  async 'meme-generator'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const source = await decodeImage(file);
    const size = Math.max(16, n(ctx.values.size, 48));
    const canvas = newCanvas(source.width, source.height);
    const context = canvas.getContext('2d')!;
    context.drawImage(source.canvas, 0, 0);
    const draw = (value: string, atTop: boolean) => {
      const text = value.toUpperCase().trim();
      if (!text) return;
      context.font = '900 ' + size + 'px Impact, "Arial Black", sans-serif';
      context.textAlign = 'center';
      context.textBaseline = atTop ? 'top' : 'bottom';
      context.lineWidth = Math.max(2, size / 9);
      context.strokeStyle = '#000000';
      context.fillStyle = '#ffffff';
      const lines = fitText(context, text, canvas.width * 0.94, size);
      lines.forEach((line, index) => {
        const y = atTop ? size * 0.7 + index * size * 1.1 : canvas.height - size * 0.7 - (lines.length - 1 - index) * size * 1.1;
        context.strokeText(line, canvas.width / 2, y);
        context.fillText(line, canvas.width / 2, y);
      });
    };
    draw(s(ctx.values.top), true);
    draw(s(ctx.values.bottom), false);
    return resultFor(file, canvas, 'image/png', 0.95, [dimensions(canvas)]);
  },

  async 'combine-images'(ctx) {
    if (ctx.files.length < 2) throw new Error('Add at least two images.');
    const sources: DecodedImage[] = [];
    for (let index = 0; index < ctx.files.length; index += 1) {
      ctx.progress('Reading image ' + (index + 1) + ' of ' + ctx.files.length);
      sources.push(await decodeImage(ctx.files[index]));
    }
    const gap = Math.max(0, n(ctx.values.gap, 12));
    const background = s(ctx.values.background, '#0E0F10');
    const layout = s(ctx.values.direction, 'horizontal');
    let width = 0;
    let height = 0;
    if (layout === 'horizontal') {
      width = sources.reduce((sum, item) => sum + item.width, 0) + gap * (sources.length - 1);
      height = Math.max(...sources.map((item) => item.height));
    } else if (layout === 'vertical') {
      width = Math.max(...sources.map((item) => item.width));
      height = sources.reduce((sum, item) => sum + item.height, 0) + gap * (sources.length - 1);
    } else {
      const columns = Math.ceil(Math.sqrt(sources.length));
      const cellWidth = Math.max(...sources.map((item) => item.width));
      const cellHeight = Math.max(...sources.map((item) => item.height));
      width = columns * cellWidth + gap * (columns - 1);
      height = Math.ceil(sources.length / columns) * cellHeight + gap * (Math.ceil(sources.length / columns) - 1);
    }
    if (width > 16000 || height > 16000) throw new Error('The combined image would be too large. Use fewer or smaller images.');
    const canvas = newCanvas(width, height);
    const context = canvas.getContext('2d')!;
    context.fillStyle = background;
    context.fillRect(0, 0, width, height);
    let cursor = 0;
    if (layout === 'horizontal') {
      for (const source of sources) {
        context.drawImage(source.canvas, cursor, (height - source.height) / 2);
        cursor += source.width + gap;
      }
    } else if (layout === 'vertical') {
      for (const source of sources) {
        context.drawImage(source.canvas, (width - source.width) / 2, cursor);
        cursor += source.height + gap;
      }
    } else {
      const columns = Math.ceil(Math.sqrt(sources.length));
      const cellWidth = Math.max(...sources.map((item) => item.width));
      const cellHeight = Math.max(...sources.map((item) => item.height));
      sources.forEach((source, index) => {
        const column = index % columns;
        const row = Math.floor(index / columns);
        context.drawImage(source.canvas, column * (cellWidth + gap) + (cellWidth - source.width) / 2, row * (cellHeight + gap) + (cellHeight - source.height) / 2);
      });
    }
    return resultFor(ctx.files[0], canvas, 'image/png', 0.95, [dimensions(canvas), { label: 'Images', value: String(sources.length) }]);
  },

  async 'split-image'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const source = await decodeImage(file);
    const columns = Math.max(1, Math.min(10, Math.round(n(ctx.values.columns, 3))));
    const rows = Math.max(1, Math.min(10, Math.round(n(ctx.values.rows, 3))));
    const items: { blob: Blob; name: string; label?: string }[] = [];
    const tileWidth = Math.ceil(source.width / columns);
    const tileHeight = Math.ceil(source.height / rows);
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const width = Math.min(tileWidth, source.width - column * tileWidth);
        const height = Math.min(tileHeight, source.height - row * tileHeight);
        if (width <= 0 || height <= 0) continue;
        const canvas = newCanvas(width, height);
        canvas.getContext('2d')!.drawImage(source.canvas, column * tileWidth, row * tileHeight, width, height, 0, 0, width, height);
        items.push({ blob: await encode(canvas, 'image/png'), name: withExt(file.name, 'png', '-r' + (row + 1) + 'c' + (column + 1)), label: 'Row ' + (row + 1) + ', column ' + (column + 1) });
      }
    }
    return {
      kind: 'files', items, zipName: withExt(file.name, 'zip', '-tiles'), preview: 'image',
      meta: [{ label: 'Tiles', value: String(items.length) }, { label: 'Tile size', value: tileWidth + ' x ' + tileHeight + ' px' }],
    };
  },

  async 'image-to-ascii'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const source = await decodeImage(file);
    const width = Math.max(20, Math.min(240, Math.round(n(ctx.values.width, 100))));
    const height = Math.max(1, Math.round((source.height / source.width) * width * 0.48));
    const canvas = newCanvas(width, height);
    const context = canvas.getContext('2d')!;
    context.drawImage(source.canvas, 0, 0, width, height);
    const data = context.getImageData(0, 0, width, height).data;
    const sets: Record<string, string> = {
      standard: ' .:-=+*#%@',
      blocks: ' .:-=+*#%@',
      minimal: ' .:*#',
    };
    const charset = sets[s(ctx.values.charset, 'standard')] || sets.standard;
    const invert = b(ctx.values.invert, false);
    const lines: string[] = [];
    for (let y = 0; y < height; y += 1) {
      let line = '';
      for (let x = 0; x < width; x += 1) {
        const offset = (y * width + x) * 4;
        const luminance = (0.299 * data[offset] + 0.587 * data[offset + 1] + 0.114 * data[offset + 2]) / 255;
        const value = invert ? 1 - luminance : luminance;
        line += charset[Math.min(charset.length - 1, Math.max(0, Math.round((1 - value) * (charset.length - 1))))];
      }
      lines.push(line.replace(/\s+$/, ''));
    }
    return {
      kind: 'text', text: lines.join('\n'), label: 'ASCII art', language: 'text',
      downloadName: withExt(file.name, 'txt', '-ascii'), mime: 'text/plain',
      meta: [{ label: 'Characters', value: width + ' x ' + height }, { label: 'Source', value: source.width + ' x ' + source.height + ' px' }],
      note: 'Use a monospace font to view the art. Lower the character width for smaller screens.',
    };
  },

  async 'color-palette-extractor'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const source = await decodeImage(file);
    const count = Math.max(3, Math.min(12, Math.round(n(ctx.values.count, 6))));
    const sample = newCanvas(Math.min(240, source.width), Math.min(240, source.height));
    sample.getContext('2d')!.drawImage(source.canvas, 0, 0, sample.width, sample.height);
    const data = sample.getContext('2d')!.getImageData(0, 0, sample.width, sample.height).data;
    const buckets = new Map<string, { r: number; g: number; b: number; count: number }>();
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 24) continue;
      const key = (data[i] >> 4) + '-' + (data[i + 1] >> 4) + '-' + (data[i + 2] >> 4);
      const bucket = buckets.get(key) || { r: 0, g: 0, b: 0, count: 0 };
      bucket.r += data[i];
      bucket.g += data[i + 1];
      bucket.b += data[i + 2];
      bucket.count += 1;
      buckets.set(key, bucket);
    }
    const total = Array.from(buckets.values()).reduce((sum, bucket) => sum + bucket.count, 0) || 1;
    const palette = Array.from(buckets.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, count)
      .map((bucket) => {
        const r = Math.round(bucket.r / bucket.count);
        const g = Math.round(bucket.g / bucket.count);
        const b = Math.round(bucket.b / bucket.count);
        const hex = '#' + [r, g, b].map((value) => value.toString(16).padStart(2, '0')).join('').toUpperCase();
        return { hex, rgb: 'rgb(' + r + ', ' + g + ', ' + b + ')', share: Math.round((bucket.count / total) * 100) };
      });
    return {
      kind: 'table',
      columns: ['Swatch', 'Hex', 'RGB', 'Coverage'],
      rows: palette.map((color) => ['', color.hex, color.rgb, color.share + '%']),
      label: 'Dominant colours',
      meta: [{ label: 'Colours', value: String(palette.length) }, { label: 'Pixels sampled', value: String(total) }],
      note: 'Swatches are shown in the preview above. Hex values are rounded to the nearest colour cluster.',
      downloadName: withExt(file.name, 'txt', '-palette'),
    };
  },

  async 'remove-exif-data'(ctx) {
    if (!ctx.files.length) throw new Error('Add at least one image.');
    const items: { blob: Blob; name: string; label?: string }[] = [];
    for (let index = 0; index < ctx.files.length; index += 1) {
      ctx.progress('Cleaning image ' + (index + 1) + ' of ' + ctx.files.length);
      const file = ctx.files[index];
      const source = await decodeImage(file);
      const mime = file.type === 'image/png' ? 'image/png' : file.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
      const canvas = canvasFromSource(source, source.width, source.height, mime === 'image/jpeg' ? '#ffffff' : '');
      const blob = await encode(canvas, mime, q(ctx.values.quality, 92));
      items.push({ blob, name: withExt(file.name, extFor(mime), '-clean'), label: fileBase(file.name) });
    }
    return {
      kind: 'files', items, zipName: 'hatemypdf-clean-images.zip', preview: 'image',
      meta: [{ label: 'Images cleaned', value: String(items.length) }],
      note: 'Re-encoding the pixels removes EXIF, GPS and camera metadata. The visual image is preserved.',
    };
  },

  async 'image-dimensions'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const source = await decodeImage(file);
    const ratio = source.width / source.height;
    const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
    const divisor = gcd(source.width, source.height);
    return {
      kind: 'table',
      columns: ['Property', 'Value'],
      rows: [
        ['File name', file.name],
        ['File size', formatBytes(file.size)],
        ['Width', source.width + ' px'],
        ['Height', source.height + ' px'],
        ['Aspect ratio', Math.round(source.width / divisor) + ':' + Math.round(source.height / divisor) + ' (' + ratio.toFixed(3) + ')'],
        ['Megapixels', ((source.width * source.height) / 1e6).toFixed(2) + ' MP'],
        ['Format', (file.type || fileExt(file.name) || 'unknown').toUpperCase()],
        ['Orientation', source.width > source.height ? 'Landscape' : source.width < source.height ? 'Portrait' : 'Square'],
      ],
      label: 'Image report',
      downloadName: withExt(file.name, 'csv', '-dimensions'),
      meta: [{ label: 'Dimensions', value: source.width + ' x ' + source.height + ' px' }],
    };
  },

  async 'image-to-base64'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const dataUrl = await blobToDataUrl(file);
    const payload = dataUrl.split(',')[1] || '';
    const type = dataUrl.slice(5, dataUrl.indexOf(';')) || file.type || 'image/png';
    return {
      kind: 'text', text: dataUrl, label: 'Data URL', language: 'text',
      downloadName: withExt(file.name, 'txt', '-base64'), mime: 'text/plain',
      meta: [
        { label: 'MIME type', value: type },
        { label: 'Base64 size', value: formatBytes(payload.length) },
        { label: 'Original size', value: formatBytes(file.size) },
      ],
      note: 'Use this data URL directly in an img src or CSS background. It is roughly 33% larger than the original file.',
    };
  },

  async 'base64-to-image'(ctx) {
    const input = s(ctx.values.input).trim();
    if (!input) throw new Error('Paste a Base64 string or data URL.');
    let blob: Blob;
    if (input.startsWith('data:')) {
      blob = dataUrlToBlob(input);
    } else {
      const clean = input.replace(/\s/g, '');
      const binary = atob(clean);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      const signature = Array.from(bytes.slice(0, 4)).map((byte) => byte.toString(16).padStart(2, '0')).join('');
      const mime = signature.startsWith('89504e47') ? 'image/png' : signature.startsWith('ffd8') ? 'image/jpeg' : signature.startsWith('52494646') ? 'image/webp' : signature.startsWith('47494638') ? 'image/gif' : 'image/png';
      blob = new Blob([bytes], { type: mime });
    }
    const source = await decodeImage(new File([blob], 'decoded', { type: blob.type || 'image/png' }));
    const mime = s(ctx.values.format, 'image/png') || 'image/png';
    const canvas = canvasFromSource(source, source.width, source.height, mime === 'image/jpeg' ? '#ffffff' : '');
    const output = await encode(canvas, mime, 0.95);
    return {
      kind: 'file', blob: output, name: 'hatemypdf-decoded.' + extFor(mime), preview: 'image',
      meta: [dimensions(canvas), { label: 'Output size', value: formatBytes(output.size) }],
    };
  },

  async 'placeholder-image'(ctx) {
    const width = Math.max(16, Math.min(6000, Math.round(n(ctx.values.width, 1200))));
    const height = Math.max(16, Math.min(6000, Math.round(n(ctx.values.height, 630))));
    const canvas = newCanvas(width, height);
    const context = canvas.getContext('2d')!;
    context.fillStyle = s(ctx.values.background, '#121315');
    context.fillRect(0, 0, width, height);
    context.strokeStyle = 'rgba(34,197,94,0.35)';
    context.lineWidth = 2;
    context.setLineDash([10, 10]);
    context.strokeRect(16, 16, width - 32, height - 32);
    const label = s(ctx.values.text, width + ' x ' + height);
    let size = Math.max(12, Math.min(width, height) * 0.14);
    context.fillStyle = s(ctx.values.color, '#22c55e');
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.font = '700 ' + size + 'px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    while (context.measureText(label).width > width * 0.82 && size > 10) {
      size -= 2;
      context.font = '700 ' + size + 'px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    }
    context.fillText(label, width / 2, height / 2);
    const mime = s(ctx.values.format, 'image/png');
    const blob = await encode(canvas, mime, 0.94);
    return {
      kind: 'file', blob, name: 'placeholder-' + width + 'x' + height + '.' + extFor(mime), preview: 'image',
      meta: [{ label: 'Dimensions', value: width + ' x ' + height + ' px' }, { label: 'Output size', value: formatBytes(blob.size) }],
    };
  },

  async 'batch-image-processor'(ctx) {
    if (!ctx.files.length) throw new Error('Add at least one image.');
    const operation = s(ctx.values.operation, 'compress');
    const mime = s(ctx.values.format, 'image/webp');
    const maxSide = Math.round(n(ctx.values.maxSide, 1920));
    const items: { blob: Blob; name: string; label?: string }[] = [];
    for (let index = 0; index < ctx.files.length; index += 1) {
      ctx.progress('Processing image ' + (index + 1) + ' of ' + ctx.files.length);
      const file = ctx.files[index];
      const source = await decodeImage(file);
      let width = source.width;
      let height = source.height;
      if (operation === 'resize' && maxSide > 0 && Math.max(width, height) > maxSide) {
        const scale = maxSide / Math.max(width, height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = canvasFromSource(source, width, height, mime === 'image/jpeg' ? '#ffffff' : '');
      const blob = await encode(canvas, mime, q(ctx.values.quality, 82));
      items.push({ blob, name: withExt(file.name, extFor(mime), '-' + operation), label: fileBase(file.name) });
    }
    return {
      kind: 'files', items, zipName: 'hatemypdf-batch.zip', preview: 'image',
      meta: [{ label: 'Images', value: String(items.length) }, { label: 'Format', value: extFor(mime).toUpperCase() }],
    };
  },

  async 'favicon-generator'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const source = await decodeImage(file);
    const sizes = [16, 32, 48, 180, 192, 512];
    const items: { blob: Blob; name: string; label?: string }[] = [];
    for (const size of sizes) {
      const canvas = newCanvas(size, size);
      const context = canvas.getContext('2d')!;
      const scale = Math.max(size / source.width, size / source.height);
      const width = source.width * scale;
      const height = source.height * scale;
      context.drawImage(source.canvas, (size - width) / 2, (size - height) / 2, width, height);
      items.push({ blob: await encode(canvas, 'image/png'), name: 'favicon-' + size + 'x' + size + '.png', label: size + ' x ' + size });
    }
    items.push({
      blob: new Blob([JSON.stringify({ name: 'HateMyPDF', icons: [{ src: '/favicon-32x32.png', sizes: '32x32', type: 'image/png' }, { src: '/favicon-192x192.png', sizes: '192x192', type: 'image/png' }] }, null, 2)], { type: 'application/manifest+json' }),
      name: 'site.webmanifest',
      label: 'Web app manifest',
    });
    return {
      kind: 'files', items, zipName: 'hatemypdf-favicons.zip', preview: 'image',
      meta: [{ label: 'Files', value: String(items.length) }, { label: 'Sizes', value: sizes.join(', ') + ' px' }],
      note: 'Add the 32 px and 192 px PNGs to your site root, then link them in your head tag.',
    };
  },

  async 'ico-generator'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const source = await decodeImage(file);
    const sizes = [16, 32, 48, 64, 128, 256];
    const pngs: { size: number; bytes: Uint8Array }[] = [];
    for (const size of sizes) {
      const canvas = newCanvas(size, size);
      const context = canvas.getContext('2d')!;
      const scale = Math.max(size / source.width, size / source.height);
      const width = source.width * scale;
      const height = source.height * scale;
      context.drawImage(source.canvas, (size - width) / 2, (size - height) / 2, width, height);
      pngs.push({ size, bytes: new Uint8Array(await (await encode(canvas, 'image/png')).arrayBuffer()) });
    }
    const header = new Uint8Array(6 + pngs.length * 16);
    const view = new DataView(header.buffer);
    view.setUint16(0, 0, true);
    view.setUint16(2, 1, true);
    view.setUint16(4, pngs.length, true);
    let offset = header.length;
    pngs.forEach((png, index) => {
      const entry = 6 + index * 16;
      header[entry] = png.size >= 256 ? 0 : png.size;
      header[entry + 1] = png.size >= 256 ? 0 : png.size;
      header[entry + 2] = 0;
      header[entry + 3] = 0;
      view.setUint16(entry + 4, 1, true);
      view.setUint16(entry + 6, 32, true);
      view.setUint32(entry + 8, png.bytes.length, true);
      view.setUint32(entry + 12, offset, true);
      offset += png.bytes.length;
    });
    const blob = new Blob([header, ...pngs.map((png) => png.bytes)], { type: 'image/x-icon' });
    return {
      kind: 'file', blob, name: 'favicon.ico', preview: 'none',
      meta: [{ label: 'Resolutions', value: sizes.join(', ') + ' px' }, { label: 'File size', value: formatBytes(blob.size) }],
      note: 'Drop favicon.ico in your site root. Modern browsers also accept the PNG favicon pack.',
    };
  },

  async 'social-resize'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an image first.');
    const targetWidth = Math.max(1, Math.round(n(ctx.values.width, 1080)));
    const targetHeight = Math.max(1, Math.round(n(ctx.values.height, 1080)));
    if (targetWidth > 12000 || targetHeight > 12000) throw new Error('That output would exceed 12000 px on one side. Choose a smaller size.');
    const source = await decodeImage(file);
    const mime = s(ctx.values.format, 'image/png');
    const canvas = newCanvas(targetWidth, targetHeight);
    const context = canvas.getContext('2d')!;
    if (mime === 'image/jpeg') {
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, targetWidth, targetHeight);
    }
    const scale = Math.max(targetWidth / source.width, targetHeight / source.height);
    const width = source.width * scale;
    const height = source.height * scale;
    ctx.progress('Framing ' + targetWidth + ' x ' + targetHeight);
    context.drawImage(source.canvas, (targetWidth - width) / 2, (targetHeight - height) / 2, width, height);
    return resultFor(file, canvas, mime, q(ctx.values.quality, 90), [
      { label: 'Original', value: source.width + ' x ' + source.height + ' px' },
      dimensions(canvas),
      { label: 'Fit', value: 'Cover crop' },
    ]);
  },

};

for (const [slug, base] of Object.entries(imagePresetAliases)) {
  const runner = imageRunners[base];
  if (runner) imageRunners[slug] = runner;
}