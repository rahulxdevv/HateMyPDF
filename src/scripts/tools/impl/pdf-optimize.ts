/* Real PDF size reduction: recompress embedded images without flattening pages. */
import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream } from 'pdf-lib';
import type { PDFDocument } from 'pdf-lib';
import { abortIfNeeded, canvasToBlob, clamp } from '../util';

export interface OptimizeOptions {
  level: 'light' | 'balanced' | 'strong';
  quality: number;
  grayscale?: boolean;
}

export interface OptimizeResult {
  bytes: Uint8Array;
  imagesRecompressed: number;
  imagesSkipped: number;
  embeddedImages: number;
}

type ImageKind = 'jpeg' | 'flate';

interface ImageInfo {
  width: number;
  height: number;
  colors: number;
  kind: ImageKind;
}

function numberValue(dict: PDFDict, key: string): number | undefined {
  const value = dict.context.lookup(dict.get(PDFName.of(key)));
  return value instanceof PDFNumber ? value.asNumber() : undefined;
}

function nameOf(value: unknown): string {
  return value instanceof PDFName ? value.asString() : '';
}

function filterName(dict: PDFDict): string {
  let filter = dict.context.lookup(dict.get(PDFName.of('Filter')));
  if (filter instanceof PDFArray) filter = dict.context.lookup(filter.get(0));
  return nameOf(filter);
}

function decodeParams(dict: PDFDict): PDFDict | undefined {
  const value = dict.context.lookup(dict.get(PDFName.of('DecodeParms')));
  if (value instanceof PDFDict) return value;
  if (value instanceof PDFArray && value.size() > 0) {
    const first = dict.context.lookup(value.get(0));
    if (first instanceof PDFDict) return first;
  }
  return undefined;
}

function imageInfo(dict: PDFDict): ImageInfo | undefined {
  if (nameOf(dict.get(PDFName.of('Subtype'))) !== '/Image') return undefined;
  if (dict.get(PDFName.of('SMask')) || dict.get(PDFName.of('Mask')) || dict.get(PDFName.of('ImageMask'))) return undefined;
  if (dict.get(PDFName.of('Decode'))) return undefined;
  if ((numberValue(dict, 'BitsPerComponent') ?? 8) !== 8) return undefined;
  const colorSpace = nameOf(dict.context.lookup(dict.get(PDFName.of('ColorSpace'))));
  if (colorSpace !== '/DeviceRGB' && colorSpace !== '/DeviceGray') return undefined;
  const filter = filterName(dict);
  if (filter !== '/DCTDecode' && filter !== '/FlateDecode') return undefined;
  const params = decodeParams(dict);
  if (filter === '/DCTDecode' && params) return undefined;
  if (filter === '/FlateDecode' && params) {
    const predictor = numberValue(params, 'Predictor') ?? 1;
    if (predictor !== 1 && predictor < 10) return undefined;
    const colors = numberValue(params, 'Colors');
    if (colors && colors !== (colorSpace === '/DeviceGray' ? 1 : 3)) return undefined;
  }
  const width = numberValue(dict, 'Width') || 0;
  const height = numberValue(dict, 'Height') || 0;
  if (!width || !height) return undefined;
  return { width, height, colors: colorSpace === '/DeviceGray' ? 1 : 3, kind: filter === '/DCTDecode' ? 'jpeg' : 'flate' };
}

function loadImage(data: Uint8Array): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([data as unknown as BlobPart], { type: 'image/jpeg' }));
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('JPEG decode failed'));
    };
    image.src = url;
  });
}

async function inflateZlib(bytes: Uint8Array): Promise<Uint8Array | undefined> {
  try {
    const stream = new Blob([bytes as unknown as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return undefined;
  }
}

function paeth(left: number, up: number, upLeft: number): number {
  const estimate = left + up - upLeft;
  const dl = Math.abs(estimate - left);
  const du = Math.abs(estimate - up);
  const dul = Math.abs(estimate - upLeft);
  if (dl <= du && dl <= dul) return left;
  if (du <= dul) return up;
  return upLeft;
}

/** Undo PNG predictors used by most Flate-compressed PDF images. */
function undoPngPredictor(raw: Uint8Array, width: number, height: number, colors: number): Uint8Array | undefined {
  const rowBytes = width * colors;
  if (raw.length < (rowBytes + 1) * height) return undefined;
  const out = new Uint8Array(rowBytes * height);
  let cursor = 0;
  for (let y = 0; y < height; y += 1) {
    const filter = raw[cursor];
    cursor += 1;
    const rowStart = y * rowBytes;
    const previousStart = (y - 1) * rowBytes;
    for (let x = 0; x < rowBytes; x += 1) {
      const rawValue = raw[cursor + x];
      const left = x >= colors ? out[rowStart + x - colors] : 0;
      const up = y > 0 ? out[previousStart + x] : 0;
      const upLeft = y > 0 && x >= colors ? out[previousStart + x - colors] : 0;
      let value = rawValue;
      if (filter === 1) value += left;
      else if (filter === 2) value += up;
      else if (filter === 3) value += Math.floor((left + up) / 2);
      else if (filter === 4) value += paeth(left, up, upLeft);
      out[rowStart + x] = value & 0xff;
    }
    cursor += rowBytes;
  }
  return out;
}

function rawToCanvas(data: Uint8Array, width: number, height: number, colors: number): HTMLCanvasElement | undefined {
  if (data.length < width * height * colors) return undefined;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let pixel = 0; pixel < width * height; pixel += 1) {
    const from = pixel * colors;
    const to = pixel * 4;
    rgba[to] = data[from];
    rgba[to + 1] = colors === 3 ? data[from + 1] : data[from];
    rgba[to + 2] = colors === 3 ? data[from + 2] : data[from];
    rgba[to + 3] = 255;
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return undefined;
  context.putImageData(new ImageData(rgba, width, height), 0, 0);
  return canvas;
}

async function decodeSource(dict: PDFDict, stream: PDFRawStream, info: ImageInfo): Promise<CanvasImageSource | undefined> {
  if (info.kind === 'jpeg') {
    try {
      return await loadImage(stream.contents);
    } catch {
      return undefined;
    }
  }
  const inflated = await inflateZlib(stream.contents);
  if (!inflated) return undefined;
  const params = decodeParams(dict);
  const predictor = params ? numberValue(params, 'Predictor') ?? 1 : 1;
  let raw: Uint8Array | undefined = inflated;
  if (predictor >= 10) raw = undoPngPredictor(inflated, info.width, info.height, info.colors);
  if (!raw) return undefined;
  return rawToCanvas(raw, info.width, info.height, info.colors);
}

/**
 * Recompress large embedded images without touching page text or vectors.
 * Balanced targets roughly 1.8 megapixels per image; strong targets 1.1.
 */
export async function optimizePdf(
  doc: PDFDocument,
  progress: (message: string) => void,
  signal: AbortSignal,
  options: OptimizeOptions,
): Promise<OptimizeResult> {
  const context = doc.context;
  const maxPixels = options.level === 'strong' ? 1_100_000 : 1_800_000;
  const quality = clamp(options.quality, 0.35, 0.9);
  const allImages = context
    .enumerateIndirectObjects()
    .filter(([, object]) => object instanceof PDFRawStream && nameOf((object as PDFRawStream).dict.get(PDFName.of('Subtype'))) === '/Image');
  const objects = allImages.filter(([, object]) => imageInfo((object as PDFRawStream).dict));

  let imagesRecompressed = 0;
  let imagesSkipped = 0;

  for (let index = 0; index < objects.length; index += 1) {
    abortIfNeeded(signal);
    const [ref, object] = objects[index];
    const stream = object as PDFRawStream;
    const dict = stream.dict;
    const info = imageInfo(dict)!;
    const pixels = info.width * info.height;

    if (pixels < 250_000 || stream.contents.length < 20_000) {
      imagesSkipped += 1;
      continue;
    }

    progress('Recompressing image ' + (index + 1) + ' of ' + objects.length);
    const source = await decodeSource(dict, stream, info);
    if (!source) {
      imagesSkipped += 1;
      continue;
    }

    const ratio = Math.sqrt(maxPixels / pixels);
    const scale = ratio < 1 ? ratio : 1;
    const width = Math.max(16, Math.round(info.width * scale));
    const height = Math.max(16, Math.round(info.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context2d = canvas.getContext('2d');
    if (!context2d) {
      imagesSkipped += 1;
      continue;
    }
    context2d.imageSmoothingEnabled = true;
    context2d.imageSmoothingQuality = 'high';
    context2d.fillStyle = '#ffffff';
    context2d.fillRect(0, 0, width, height);
    context2d.drawImage(source, 0, 0, width, height);

    if (options.grayscale) {
      const data = context2d.getImageData(0, 0, width, height);
      for (let offset = 0; offset < data.data.length; offset += 4) {
        const value = 0.299 * data.data[offset] + 0.587 * data.data[offset + 1] + 0.114 * data.data[offset + 2];
        data.data[offset] = value;
        data.data[offset + 1] = value;
        data.data[offset + 2] = value;
      }
      context2d.putImageData(data, 0, 0);
    }

    const blob = await canvasToBlob(canvas, 'image/jpeg', quality);
    const encoded = new Uint8Array(await blob.arrayBuffer());
    if (encoded.length >= stream.contents.length * 0.94) {
      imagesSkipped += 1;
      continue;
    }

    dict.set(PDFName.of('Filter'), PDFName.of('DCTDecode'));
    dict.set(PDFName.of('Width'), PDFNumber.of(width));
    dict.set(PDFName.of('Height'), PDFNumber.of(height));
    dict.set(PDFName.of('BitsPerComponent'), PDFNumber.of(8));
    dict.set(PDFName.of('ColorSpace'), PDFName.of(options.grayscale ? 'DeviceGray' : 'DeviceRGB'));
    dict.delete(PDFName.of('DecodeParms'));
    context.assign(ref, PDFRawStream.of(dict, encoded));
    imagesRecompressed += 1;
  }

  const bytes = await doc.save({ useObjectStreams: true, addDefaultPage: false, objectsPerTick: 200 });
  return { bytes, imagesRecompressed, imagesSkipped, embeddedImages: allImages.length };
}