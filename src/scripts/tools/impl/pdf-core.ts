/* Shared PDF primitives built on pdf-lib and pdf.js. */
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import type { PDFFont, PDFPage } from 'pdf-lib';
import { abortIfNeeded, clamp, parseRanges } from '../util';

export { PDFDocument, StandardFonts, degrees, rgb };
export type { PDFFont, PDFPage };

export function pdfBlob(bytes: Uint8Array): Blob {
  return new Blob([bytes as unknown as BlobPart], { type: 'application/pdf' });
}

export async function openDocument(bytes: Uint8Array | ArrayBuffer): Promise<PDFDocument> {
  return PDFDocument.load(bytes, { ignoreEncryption: false, updateMetadata: false });
}

export async function saveDocument(doc: PDFDocument): Promise<Uint8Array> {
  return doc.save({ useObjectStreams: true, addDefaultPage: false, objectsPerTick: 200 });
}

const REPLACEMENTS: Record<string, string> = {
  '\u2018': "'", '\u2019': "'", '\u201c': '"', '\u201d': '"',
  '\u2013': '-', '\u2014': '-', '\u2026': '...', '\u00a0': ' ',
  '\u2022': '-', '\u2192': '->', '\u2190': '<-', '\u00d7': 'x',
  '\u2264': '<=', '\u2265': '>=', '\u20ac': 'EUR', '\u00a3': 'GBP',
};

/** pdf-lib standard fonts only cover WinAnsi, so unsupported glyphs become safe ASCII. */
export function winAnsi(text: string): string {
  return Array.from(String(text ?? '')).map((char) => {
    if (REPLACEMENTS[char]) return REPLACEMENTS[char];
    const code = char.codePointAt(0) ?? 63;
    if (code === 9 || code === 10 || code === 13) return char;
    if (code >= 32 && code <= 126) return char;
    if (code >= 160 && code <= 255) return char;
    return '?';
  }).join('');
}

export interface TextOptions {
  x: number;
  y: number;
  size?: number;
  font?: PDFFont;
  color?: { r: number; g: number; b: number };
  maxWidth?: number;
  lineHeight?: number;
  align?: 'left' | 'center' | 'right';
  opacity?: number;
}

export function wrapText(text: string, font: PDFFont, size: number, maxWidth?: number): string[] {
  const safe = winAnsi(text);
  if (!maxWidth || maxWidth <= 0) return safe.split(/\r?\n/);
  const lines: string[] = [];
  for (const paragraph of safe.split(/\r?\n/)) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (!words.length) {
      lines.push('');
      continue;
    }
    let line = '';
    for (const word of words) {
      const candidate = line ? line + ' ' + word : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth || !line) {
        line = candidate;
      } else {
        lines.push(line);
        line = word;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

export function drawTextBlock(page: PDFPage, text: string, options: TextOptions): number {
  const font = options.font || page.doc.getForm().getDefaultFont();
  const size = options.size ?? 11;
  const lineHeight = options.lineHeight ?? size * 1.4;
  const color = options.color || { r: 0, g: 0, b: 0 };
  const lines = wrapText(text, font, size, options.maxWidth);
  let y = options.y;
  for (const line of lines) {
    const width = font.widthOfTextAtSize(line, size);
    let x = options.x;
    if (options.align === 'center') x = options.x - width / 2;
    else if (options.align === 'right') x = options.x - width;
    page.drawText(line, { x, y, size, font, color: rgb(color.r, color.g, color.b), opacity: options.opacity ?? 1 });
    y -= lineHeight;
  }
  return y;
}

export function colorFromHex(hex: string): { r: number; g: number; b: number } {
  const value = String(hex || '#000000').replace('#', '');
  const full = value.length === 3 ? value.split('').map((c) => c + c).join('') : value.padEnd(6, '0').slice(0, 6);
  const number = Number.parseInt(full, 16);
  return { r: ((number >> 16) & 255) / 255, g: ((number >> 8) & 255) / 255, b: (number & 255) / 255 };
}

export function hexFromColor(color: { red?: number; green?: number; blue?: number } | undefined): string {
  if (!color) return '#000000';
  const to = (value: number | undefined) => Math.round(clamp(value ?? 0, 0, 1) * 255).toString(16).padStart(2, '0');
  return '#' + to(color.red) + to(color.green) + to(color.blue);
}

export interface Placement {
  x: number;
  y: number;
  align: 'left' | 'center' | 'right';
}

export function placement(page: PDFPage, position: string, margin = 36, size = 11): Placement {
  const width = page.getWidth();
  const height = page.getHeight();
  switch (position) {
    case 'top-left':
      return { x: margin, y: height - margin - size, align: 'left' };
    case 'top-center':
      return { x: width / 2, y: height - margin - size, align: 'center' };
    case 'top-right':
      return { x: width - margin, y: height - margin - size, align: 'right' };
    case 'bottom-left':
      return { x: margin, y: margin, align: 'left' };
    case 'bottom-center':
      return { x: width / 2, y: margin, align: 'center' };
    case 'bottom-right':
      return { x: width - margin, y: margin, align: 'right' };
    case 'center':
      return { x: width / 2, y: height / 2, align: 'center' };
    default:
      return { x: margin, y: margin, align: 'left' };
  }
}

export async function standardFont(doc: PDFDocument, name: 'Helvetica' | 'HelveticaBold' | 'HelveticaOblique' | 'TimesRoman' | 'Courier'): Promise<PDFFont> {
  return doc.embedFont(StandardFonts[name]);
}

export function pageCount(doc: PDFDocument): number {
  return doc.getPageCount();
}

export function selectedPages(doc: PDFDocument, spec: string): number[] {
  return parseRanges(spec, doc.getPageCount());
}

export function assertNotAborted(signal: AbortSignal): void {
  abortIfNeeded(signal);
}

/** Replace the document with a rasterised version, useful for compression and grayscale. */
export async function rasterizeToPdf(
  file: Blob,
  options: { scale: number; quality: number; grayscale?: boolean; format?: 'jpeg' | 'png'; background?: string },
  progress: (message: string) => void,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const { openPdf, renderPdfPage, canvasToBlob, abortIfNeeded: check } = await import('../util');
  const source = await openPdf(file);
  const output = await PDFDocument.create();
  output.setProducer('HateMyPDF');
  output.setCreator('HateMyPDF');
  for (let index = 1; index <= source.numPages; index += 1) {
    check(signal);
    progress('Rendering page ' + index + ' of ' + source.numPages);
    const page = await source.getPage(index);
    const canvas = await renderPdfPage(page, options.scale, options.background || '#ffffff');
    if (options.grayscale) {
      const ctx = canvas.getContext('2d')!;
      const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < image.data.length; i += 4) {
        const value = 0.299 * image.data[i] + 0.587 * image.data[i + 1] + 0.114 * image.data[i + 2];
        image.data[i] = value;
        image.data[i + 1] = value;
        image.data[i + 2] = value;
      }
      ctx.putImageData(image, 0, 0);
    }
    const blob = await canvasToBlob(canvas, options.format === 'png' ? 'image/png' : 'image/jpeg', options.quality);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const embedded = options.format === 'png' ? await output.embedPng(bytes) : await output.embedJpg(bytes);
    const viewport = page.getViewport({ scale: options.scale });
    const pdfPage = output.addPage([viewport.width, viewport.height]);
    pdfPage.drawImage(embedded, { x: 0, y: 0, width: viewport.width, height: viewport.height });
  }
  return saveDocument(output);
}

/** Extract text lines from every page using pdf.js. */
export async function textByPage(file: Blob, signal: AbortSignal, progress: (message: string) => void, keepLayout = false): Promise<string[][]> {
  const { openPdf, pageTextLines, abortIfNeeded: check } = await import('../util');
  const doc = await openPdf(file);
  const pages: string[][] = [];
  for (let index = 1; index <= doc.numPages; index += 1) {
    check(signal);
    progress('Reading page ' + index + ' of ' + doc.numPages);
    const page = await doc.getPage(index);
    pages.push(await pageTextLines(page, keepLayout));
  }
  return pages;
}