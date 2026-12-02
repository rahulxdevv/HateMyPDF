/* PDF editing, protection and stamping tools. */
import type { RunContext, RunResult, Metric } from '../../../lib/tools/types';
import {
  PDFDocument, StandardFonts, degrees, rgb,
  openDocument, saveDocument, pdfBlob, winAnsi, wrapText, drawTextBlock, colorFromHex,
  placement, selectedPages, rasterizeToPdf, assertNotAborted,
} from './pdf-core';
import { fileBase, formatBytes, parseNumber, parseRanges, outputName, formatBytes as size } from '../util';

const s = (value: unknown, fallback = ''): string => (value === undefined || value === null ? fallback : String(value));
const n = (value: unknown, fallback = 0): number => {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  return Number.isFinite(parsed) ? parsed : fallback;
};
const b = (value: unknown, fallback = false): boolean => (typeof value === 'boolean' ? value : value === 'true' ? true : value === 'false' ? false : fallback);

function metaSize(before: number, after: number): Metric[] {
  return [
    { label: 'Original size', value: size(before) },
    { label: 'New size', value: size(after) },
    { label: 'Saved', value: before > after ? size(before - after) + ' (' + Math.round(((before - after) / before) * 100) + '%)' : 'No reduction' },
  ];
}

function stripMetadata(doc: any): void {
  doc.setTitle('');
  doc.setAuthor('');
  doc.setSubject('');
  doc.setKeywords([]);
  doc.setCreator('HateMyPDF');
  doc.setProducer('HateMyPDF');
}

async function requireFile(ctx: RunContext, index = 0): Promise<File> {
  const file = ctx.files[index];
  if (!file) throw new Error('Choose a file first.');
  return file;
}

async function loadFile(ctx: RunContext): Promise<{ file: File; doc: any; bytes: Uint8Array }> {
  const file = await requireFile(ctx);
  const bytes = new Uint8Array(await file.arrayBuffer());
  let doc;
  try {
    doc = await openDocument(bytes);
  } catch (error) {
    throw new Error('This PDF could not be opened. If it is password protected, unlock it first.');
  }
  return { file, doc, bytes };
}

export const editRunners: Record<string, (ctx: RunContext) => Promise<RunResult>> = {
 async 'compress-pdf'(ctx) {
 const { file } = await loadFile(ctx);
 const level = s(ctx.values.level, 'balanced');
 const dpi = n(ctx.values.dpi, 150);
 ctx.progress('Reading document');
 assertNotAborted(ctx.signal);
 if (level === 'strong') {
 const bytes = await rasterizeToPdf(file, { scale: dpi / 72, quality: 0.72 }, ctx.progress, ctx.signal);
 return {
 kind: 'file',
 blob: pdfBlob(bytes),
 name: outputName(file.name, '-compressed', 'pdf'),
 preview: 'pdf',
 meta: metaSize(file.size, bytes.length).concat([{ label: 'Mode', value: 'Rasterised at ' + dpi + ' DPI' }]),
 note: 'Strong compression rebuilds every page as an image. Text is no longer selectable in the result.',
 };
 }

 const doc = await openDocument(new Uint8Array(await file.arrayBuffer()));
 ctx.progress('Rebuilding document structure');
 stripMetadata(doc);
 if (level === 'balanced') {
 try {
 doc.getForm().flatten();
 } catch {
 /* no form fields */
 }
 }

 const { optimizePdf } = await import('./pdf-optimize');
 const normal = await saveDocument(doc);
 let best = normal;
 let recompressed = 0;
 let embeddedImages = 0;
 let rasterised = false;

 if (level === 'balanced') {
 const optimised = await optimizePdf(doc, ctx.progress, ctx.signal, { level: 'balanced', quality: 0.66 });
 embeddedImages = optimised.embeddedImages;
 if (optimised.bytes.length < best.length) {
 best = optimised.bytes;
 recompressed = optimised.imagesRecompressed;
 }
 // If image streams are in a format we cannot rewrite, or barely shrink, fall back
 // to rebuilding pages only when that actually produces a materially smaller file.
 if (embeddedImages > 0 && best.length > file.size * 0.88) {
 const raster = await rasterizeToPdf(file, { scale: 140 / 72, quality: 0.64 }, ctx.progress, ctx.signal);
 if (raster.length < best.length * 0.94) {
 best = raster;
 rasterised = true;
 recompressed = 0;
 }
 }
 }

 const notes: string[] = [];
 if (rasterised) notes.push('Pages were rebuilt as optimised images because the embedded images could not be reduced in place. Text is no longer selectable.');
 if (recompressed > 0) notes.push(recompressed + (recompressed === 1 ? ' image was' : ' images were') + ' recompressed. Text and vectors stay sharp.');
 if (best.length >= file.size) notes.push('This document is already close to its smallest size. Strong mode rebuilds pages as images and can still help.');
 else if (recompressed === 0 && !rasterised && embeddedImages === 0) notes.push('No photographs were found. The saving comes from rewriting the document structure.');

 const metrics = metaSize(file.size, best.length).concat([{ label: 'Pages', value: String(doc.getPageCount()) }]);
 if (recompressed > 0) metrics.push({ label: 'Images recompressed', value: String(recompressed) });
 if (rasterised) metrics.push({ label: 'Mode', value: 'Pages rebuilt at 140 DPI' });

 return {
 kind: 'file',
 blob: pdfBlob(best),
 name: outputName(file.name, '-compressed', 'pdf'),
 preview: 'pdf',
 meta: metrics,
 note: notes.length ? notes.join(' ') : undefined,
 };
 },


  async 'merge-pdf'(ctx) {
    if (ctx.files.length < 2) throw new Error('Add at least two PDF files to merge.');
    const merged = await PDFDocument.create();
    merged.setProducer('HateMyPDF');
    let totalPages = 0;
    for (let index = 0; index < ctx.files.length; index += 1) {
      assertNotAborted(ctx.signal);
      ctx.progress('Merging file ' + (index + 1) + ' of ' + ctx.files.length);
      const file = ctx.files[index];
      const doc = await PDFDocument.load(await file.arrayBuffer());
      const pages = await merged.copyPages(doc, doc.getPageIndices());
      pages.forEach((page) => merged.addPage(page));
      totalPages += pages.length;
    }
    const bytes = await saveDocument(merged);
    return {
      kind: 'file',
      blob: pdfBlob(bytes),
      name: 'hatemypdf-merged.pdf',
      preview: 'pdf',
      meta: [
        { label: 'Files merged', value: String(ctx.files.length) },
        { label: 'Pages', value: String(totalPages) },
        { label: 'Output size', value: formatBytes(bytes.length) },
      ],
    };
  },

  async 'split-pdf'(ctx) {
    const { file, doc } = await loadFile(ctx);
    const mode = s(ctx.values.mode, 'single');
    const total = doc.getPageCount();
    const parts: { pages: number[]; label: string }[] = [];
    const rangeText = s(ctx.values.ranges).trim();
    if (!rangeText) {
      for (let index = 0; index < total; index += 1) parts.push({ pages: [index], label: 'page-' + (index + 1) });
    } else if (mode === 'separate') {
      const chunks = rangeText.split(',').map((chunk) => chunk.trim()).filter(Boolean);
      for (const range of chunks) {
        const pages = parseRanges(range, total).map((page) => page - 1);
        parts.push({ pages, label: 'pages-' + range.replace(/[^0-9-]/g, '') });
      }
    } else {
      const pages = parseRanges(rangeText, total).map((page) => page - 1);
      parts.push({ pages, label: 'selected-pages' });
    }
    const outputs: { blob: Blob; name: string; label?: string }[] = [];
    for (let index = 0; index < parts.length; index += 1) {
      assertNotAborted(ctx.signal);
      ctx.progress('Building part ' + (index + 1) + ' of ' + parts.length);
      const part = parts[index];
      const output = await PDFDocument.create();
      const copied = await output.copyPages(doc, part.pages);
      copied.forEach((page) => output.addPage(page));
      const bytes = await saveDocument(output);
      outputs.push({ blob: pdfBlob(bytes), name: fileBase(file.name) + '-' + part.label + '.pdf', label: part.label });
    }
    const meta: Metric[] = [
      { label: 'Pages split', value: String(total) },
      { label: 'Files created', value: String(outputs.length) },
    ];
    if (outputs.length === 1) return { kind: 'file', blob: outputs[0].blob, name: outputs[0].name, preview: 'pdf', meta };
    return { kind: 'files', items: outputs, zipName: fileBase(file.name) + '-split.zip', preview: 'pdf', meta };
  },

  async 'organize-pdf'(ctx) {
    const { file, doc } = await loadFile(ctx);
    const order = parseRanges(s(ctx.values.order, '1-' + doc.getPageCount()), doc.getPageCount());
    const output = await PDFDocument.create();
    const copied = await output.copyPages(doc, order.map((page) => page - 1));
    copied.forEach((page) => output.addPage(page));
    const bytes = await saveDocument(output);
    return {
      kind: 'file', blob: pdfBlob(bytes), name: outputName(file.name, '-organised', 'pdf'), preview: 'pdf',
      meta: [{ label: 'Pages', value: String(output.getPageCount()) }, { label: 'Output size', value: formatBytes(bytes.length) }],
      note: 'Page order: ' + order.join(', '),
    };
  },

  async 'remove-pdf-pages'(ctx) {
    const { file, doc } = await loadFile(ctx);
    const total = doc.getPageCount();
    const remove = new Set(parseRanges(s(ctx.values.pages, ''), total));
    const keep = Array.from({ length: total }, (_, index) => index + 1).filter((page) => !remove.has(page));
    if (!keep.length) throw new Error('You selected every page. Leave at least one page in the document.');
    const output = await PDFDocument.create();
    const copied = await output.copyPages(doc, keep.map((page) => page - 1));
    copied.forEach((page) => output.addPage(page));
    const bytes = await saveDocument(output);
    return {
      kind: 'file', blob: pdfBlob(bytes), name: outputName(file.name, '-edited', 'pdf'), preview: 'pdf',
      meta: [{ label: 'Removed', value: String(total - keep.length) + ' pages' }, { label: 'Remaining', value: String(keep.length) + ' pages' }],
    };
  },

  async 'rotate-pdf'(ctx) {
    const { file, doc } = await loadFile(ctx);
    const angle = n(ctx.values.angle, 90);
    const pages = selectedPages(doc, s(ctx.values.pages, ''));
    for (const number of pages) {
      const page = doc.getPage(number - 1);
      page.setRotation(degrees((page.getRotation().angle + angle + 360) % 360));
    }
    const bytes = await saveDocument(doc);
    return {
      kind: 'file', blob: pdfBlob(bytes), name: outputName(file.name, '-rotated', 'pdf'), preview: 'pdf',
      meta: [{ label: 'Pages rotated', value: String(pages.length) }, { label: 'Rotation', value: angle + ' degrees' }],
    };
  },

  async 'reverse-pdf'(ctx) {
    const { file, doc } = await loadFile(ctx);
    const indices = doc.getPageIndices().reverse();
    const output = await PDFDocument.create();
    const pages = await output.copyPages(doc, indices);
    pages.forEach((page) => output.addPage(page));
    const bytes = await saveDocument(output);
    return { kind: 'file', blob: pdfBlob(bytes), name: outputName(file.name, '-reversed', 'pdf'), preview: 'pdf', meta: [{ label: 'Pages', value: String(output.getPageCount()) }] };
  },

  async 'duplicate-pdf-pages'(ctx) {
    const { file, doc } = await loadFile(ctx);
    const total = doc.getPageCount();
    const selected = parseRanges(s(ctx.values.pages), total).map((page) => page - 1);
    if (!selected.length) throw new Error('Choose at least one page to duplicate.');
    const output = await PDFDocument.create();
    const pages = await output.copyPages(doc, [...doc.getPageIndices(), ...selected]);
    pages.forEach((page) => output.addPage(page));
    const bytes = await saveDocument(output);
    return {
      kind: 'file', blob: pdfBlob(bytes), name: outputName(file.name, '-duplicated', 'pdf'), preview: 'pdf',
      meta: [
        { label: 'Original pages', value: String(total) },
        { label: 'Pages copied', value: String(selected.length) },
        { label: 'New pages', value: String(output.getPageCount()) },
      ],
      note: 'The selected pages were appended to the end of the document in the order you entered.',
    };
  },

  async 'extract-odd-even-pages'(ctx) {
    const { file, doc } = await loadFile(ctx);
    const parity = s(ctx.values.parity, 'odd');
    const keep = doc.getPageIndices().filter((index) => (parity === 'odd' ? index % 2 === 0 : index % 2 === 1));
    if (!keep.length) throw new Error('This PDF has no ' + parity + ' pages.');
    const output = await PDFDocument.create();
    const pages = await output.copyPages(doc, keep);
    pages.forEach((page) => output.addPage(page));
    const bytes = await saveDocument(output);
    return {
      kind: 'file', blob: pdfBlob(bytes), name: outputName(file.name, '-' + parity, 'pdf'), preview: 'pdf',
      meta: [{ label: 'Pages kept', value: String(keep.length) }],
    };
  },

  async 'delete-blank-pages'(ctx) {
    const { file, doc } = await loadFile(ctx);
    const { openPdf, loadPdfJs } = await import('../util');
    const pdfjs = await loadPdfJs();
    const source = await openPdf(file);
    const blank: number[] = [];
    for (let index = 1; index <= source.numPages; index += 1) {
      assertNotAborted(ctx.signal);
      ctx.progress('Scanning page ' + index + ' of ' + source.numPages);
      const page = await source.getPage(index);
      const content = await page.getTextContent();
      const hasText = content.items.some((item: any) => 'str' in item && String(item.str).trim().length > 0);
      if (hasText) continue;
      const ops = await page.getOperatorList();
      const hasImage = ops.fnArray.some((fn: number) => fn === pdfjs.OPS.paintImageXObject || fn === pdfjs.OPS.paintInlineImageXObject || fn === pdfjs.OPS.paintImageMaskXObject);
      if (!hasImage) blank.push(index);
    }
    if (!blank.length) {
      return { kind: 'text', text: 'No blank pages were found. Every page contains text or an image.', label: 'Scan complete', meta: [{ label: 'Pages scanned', value: String(doc.getPageCount()) }] };
    }
    for (const pageNumber of blank.reverse()) doc.removePage(pageNumber - 1);
    const bytes = await saveDocument(doc);
    return {
      kind: 'file', blob: pdfBlob(bytes), name: outputName(file.name, '-cleaned', 'pdf'), preview: 'pdf',
      meta: [{ label: 'Blank pages removed', value: String(blank.length) }, { label: 'Pages remaining', value: String(doc.getPageCount()) }],
    };
  },

  async 'crop-pdf'(ctx) {
    const { file, doc } = await loadFile(ctx);
    const top = Math.max(0, n(ctx.values.top, 0));
    const right = Math.max(0, n(ctx.values.right, 0));
    const bottom = Math.max(0, n(ctx.values.bottom, 0));
    const left = Math.max(0, n(ctx.values.left, 0));
    doc.getPages().forEach((page: any) => {
      const width = page.getWidth() - left - right;
      const height = page.getHeight() - top - bottom;
      if (width <= 10 || height <= 10) return;
      page.setCropBox(left, bottom, width, height);
    });
    const bytes = await saveDocument(doc);
    return {
      kind: 'file', blob: pdfBlob(bytes), name: outputName(file.name, '-cropped', 'pdf'), preview: 'pdf',
      meta: [
        { label: 'Top / bottom', value: Math.round(top) + ' / ' + Math.round(bottom) + ' pt' },
        { label: 'Left / right', value: Math.round(left) + ' / ' + Math.round(right) + ' pt' },
        { label: 'Pages', value: String(doc.getPageCount()) },
      ],
      note: 'Only the visible CropBox changed; the original page content and page dimensions are preserved.',
    };
  },

  async 'resize-pdf'(ctx) {
    const { file, doc } = await loadFile(ctx);
    const preset = s(ctx.values.size, 'a4');
    const orientation = s(ctx.values.orientation, 'auto');
    const percent = Math.max(50, Math.min(150, n(ctx.values.scale, 100))) / 100;
    const sizes: Record<string, [number, number]> = {
      a4: [595.28, 841.89], letter: [612, 792], legal: [612, 1008],
      a3: [841.89, 1190.55], a5: [419.53, 595.28], b5: [498.9, 708.66],
      b4: [708.66, 1003.94], tabloid: [792, 1224], executive: [521.86, 756],
      a6: [297.64, 419.53],
    };
    const base = sizes[preset] || sizes.a4;
    doc.getPages().forEach((page: any) => {
      const originalWidth = page.getWidth();
      const originalHeight = page.getHeight();
      if (preset === 'keep') {
        if (percent === 1) return;
        page.scaleContent(percent, percent);
        page.translateContent(originalWidth * (1 - percent) / 2, originalHeight * (1 - percent) / 2);
        return;
      }
      const portrait = orientation === 'portrait' ? true : orientation === 'landscape' ? false : originalHeight >= originalWidth;
      const [shortSide, longSide] = base;
      const targetWidth = portrait ? shortSide : longSide;
      const targetHeight = portrait ? longSide : shortSide;
      const scale = Math.min(targetWidth / originalWidth, targetHeight / originalHeight) * percent;
      page.setSize(targetWidth, targetHeight);
      page.scaleContent(scale, scale);
      page.translateContent((targetWidth - originalWidth * scale) / 2, (targetHeight - originalHeight * scale) / 2);
    });
    const bytes = await saveDocument(doc);
    return {
      kind: 'file', blob: pdfBlob(bytes), name: outputName(file.name, preset === 'keep' ? '-scaled' : '-resized-' + preset, 'pdf'), preview: 'pdf',
      meta: [
        { label: 'Page size', value: preset === 'keep' ? 'Original' : preset.toUpperCase() + (orientation === 'auto' ? '' : ' ' + orientation) },
        { label: 'Content scale', value: Math.round(percent * 100) + '%' },
        { label: 'Pages', value: String(doc.getPageCount()) },
      ],
      note: preset === 'keep'
        ? 'Page dimensions are unchanged. Content is scaled around the page centre.'
        : 'Pages are set to the target size and content is fitted to the page before the extra scale is applied.',
    };
  },

  async 'pdf-margins'(ctx) {
    const { file, doc } = await loadFile(ctx);
    const margin = Math.max(0, n(ctx.values.margin, 12)) * 72 / 25.4;
    const output = await PDFDocument.create();
    for (let index = 0; index < doc.getPageCount(); index += 1) {
      assertNotAborted(ctx.signal);
      ctx.progress('Adding margins to page ' + (index + 1));
      const source = doc.getPage(index);
      const page = output.addPage([source.getWidth() + margin * 2, source.getHeight() + margin * 2]);
      const embedded = await output.embedPage(source);
      page.drawPage(embedded, { x: margin, y: margin, width: source.getWidth(), height: source.getHeight() });
    }
    const bytes = await saveDocument(output);
    return {
      kind: 'file', blob: pdfBlob(bytes), name: outputName(file.name, '-margin', 'pdf'), preview: 'pdf',
      meta: [{ label: 'Margin', value: n(ctx.values.margin, 12) + ' mm' }, { label: 'Pages', value: String(output.getPageCount()) }],
    };
  },

  async 'flatten-pdf'(ctx) {
    const { file, doc } = await loadFile(ctx);
    try {
      doc.getForm().flatten();
    } catch {
      /* no fields */
    }
    const { PDFName } = await import('pdf-lib');
    doc.getPages().forEach((page: any) => page.node.delete(PDFName.of('Annots')));
    const bytes = await saveDocument(doc);
    return {
      kind: 'file', blob: pdfBlob(bytes), name: outputName(file.name, '-flattened', 'pdf'), preview: 'pdf',
      meta: [{ label: 'Pages', value: String(doc.getPageCount()) }, { label: 'Output size', value: formatBytes(bytes.length) }],
      note: 'Form fields are now part of the page content. Links and annotations were removed.',
    };
  },

  async 'protect-pdf'(ctx) {
    const file = await requireFile(ctx);
    const password = s(ctx.values.password);
    if (password.length < 8) throw new Error('Use a password with at least 8 characters.');
    if (password !== s(ctx.values.confirm)) throw new Error('The passwords do not match.');
    const allowPrinting = b(ctx.values.allowPrinting, true);
    const allowCopying = b(ctx.values.allowCopying, false);
    ctx.progress('Encrypting document');
    const { encryptPDF } = await import('@pdfsmaller/pdf-encrypt');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const encrypted = await encryptPDF(bytes, password, {
      ownerPassword: password,
      algorithm: 'AES-256',
      allowPrinting,
      allowCopying,
      allowModifying: false,
      allowAnnotating: false,
    } as any);
    return {
      kind: 'file', blob: pdfBlob(encrypted), name: outputName(file.name, '-protected', 'pdf'), preview: 'pdf',
      meta: [
        { label: 'Encryption', value: 'AES-256' },
        { label: 'Printing', value: allowPrinting ? 'Allowed' : 'Blocked' },
        { label: 'Copying', value: allowCopying ? 'Allowed' : 'Blocked' },
        { label: 'Output size', value: formatBytes(encrypted.length) },
      ],
      note: 'Keep this password safe. There is no recovery mechanism and nothing is stored on a server.',
    };
  },

  async 'unlock-pdf'(ctx) {
    const file = await requireFile(ctx);
    const password = s(ctx.values.password);
    ctx.progress('Removing encryption');
    const { decryptPDF, isEncrypted } = await import('@pdfsmaller/pdf-decrypt');
    const bytes = new Uint8Array(await file.arrayBuffer());
    let encrypted = false;
    try {
      const state = await isEncrypted(bytes);
      encrypted = Boolean(state.encrypted);
    } catch {
      encrypted = true;
    }
    if (!encrypted) {
      return { kind: 'file', blob: pdfBlob(bytes), name: outputName(file.name, '-unlocked', 'pdf'), preview: 'pdf', meta: [{ label: 'Encryption', value: 'None found' }], note: 'This PDF was not password protected. The original file is returned unchanged.' };
    }
    const decrypted = await decryptPDF(bytes, password);
    return {
      kind: 'file', blob: pdfBlob(decrypted), name: outputName(file.name, '-unlocked', 'pdf'), preview: 'pdf',
      meta: [{ label: 'Encryption', value: 'Removed' }, { label: 'Output size', value: formatBytes(decrypted.length) }],
    };
  },

  async 'pdf-metadata-editor'(ctx) {
    const { file, doc } = await loadFile(ctx);
    doc.setTitle(s(ctx.values.title));
    doc.setAuthor(s(ctx.values.author));
    doc.setSubject(s(ctx.values.subject));
    doc.setKeywords(s(ctx.values.keywords).split(',').map((word) => word.trim()).filter(Boolean));
    doc.setCreator(s(ctx.values.creator, 'HateMyPDF'));
    doc.setProducer(s(ctx.values.producer, 'HateMyPDF'));
    doc.setModificationDate(new Date());
    const bytes = await saveDocument(doc);
    return {
      kind: 'file', blob: pdfBlob(bytes), name: outputName(file.name, '-metadata', 'pdf'), preview: 'pdf',
      meta: [
        { label: 'Title', value: s(ctx.values.title) || 'Cleared' },
        { label: 'Author', value: s(ctx.values.author) || 'Cleared' },
        { label: 'Producer', value: s(ctx.values.producer) || 'HateMyPDF' },
      ],
      note: 'Document metadata is embedded in the file itself. No tracking data is added.',
    };
  },

  async 'remove-pdf-metadata'(ctx) {
    const { file, doc } = await loadFile(ctx);
    stripMetadata(doc);
    doc.setModificationDate(new Date());
    const bytes = await saveDocument(doc);
    return {
      kind: 'file', blob: pdfBlob(bytes), name: outputName(file.name, '-clean', 'pdf'), preview: 'pdf',
      meta: [{ label: 'Metadata', value: 'Cleared' }, { label: 'Output size', value: formatBytes(bytes.length) }],
      note: 'Title, author, subject, keywords and producer were removed. Embedded XMP packets are discarded when the document is rebuilt.',
    };
  },

  async 'pdf-grayscale'(ctx) {
    const file = await requireFile(ctx);
    const dpi = n(ctx.values.dpi, 150);
    const bytes = await rasterizeToPdf(file, { scale: dpi / 72, quality: 0.82, grayscale: true, background: '#ffffff' }, ctx.progress, ctx.signal);
    return {
      kind: 'file', blob: pdfBlob(bytes), name: outputName(file.name, '-grayscale', 'pdf'), preview: 'pdf',
      meta: metaSize(file.size, bytes.length).concat([{ label: 'Rendering', value: dpi + ' DPI' }]),
      note: 'Pages are rendered in grayscale, so text becomes an image. Use strong compression if you need a smaller file too.',
    };
  },

  async 'extract-pdf-images'(ctx) {
    const file = await requireFile(ctx);
    const { openPdf, loadPdfJs, renderPdfPage } = await import('../util');
    const pdfjs = await loadPdfJs();
    const doc = await openPdf(file);
    const minSize = Math.max(0, n(ctx.values.minSize, 80));
    const items: { blob: Blob; name: string; label?: string }[] = [];
    let candidates = 0;
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
      assertNotAborted(ctx.signal);
      ctx.progress('Inspecting page ' + pageNumber + ' of ' + doc.numPages);
      const page = await doc.getPage(pageNumber);
      const ops = await page.getOperatorList();
      const ids = new Set<string>();
      const inline: any[] = [];
      for (let index = 0; index < ops.fnArray.length; index += 1) {
        const fn = ops.fnArray[index];
        const argument = ops.argsArray[index]?.[0];
        if (fn === pdfjs.OPS.paintImageXObject) {
          if (typeof argument === 'string') ids.add(argument);
        } else if (fn === pdfjs.OPS.paintInlineImageXObject) {
          if (argument && typeof argument === 'object') inline.push(argument);
        } else if (fn === pdfjs.OPS.paintImageMaskXObject) {
          if (typeof argument === 'string') ids.add(argument);
        }
      }
      if (!ids.size && !inline.length) continue;
      const found: any[] = [...inline];
      if (ids.size) {
        // Rendering once forces pdf.js to resolve the image objects referenced by the page.
        ctx.progress('Decoding images on page ' + pageNumber);
        await renderPdfPage(page, 0.2, '#ffffff');
        for (const id of ids) {
          try {
            const image = page.objs.get(id);
            if (image) found.push(image);
          } catch {
            /* Image is not available without a render pass. */
          }
        }
      }
      candidates += found.length;
      for (const image of found) {
        const canvas = await imageToCanvas(image);
        if (!canvas) continue;
        if (Math.max(canvas.width, canvas.height) < minSize) continue;
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
        if (!blob) continue;
        items.push({ blob, name: fileBase(file.name) + '-p' + pageNumber + '-' + items.length + '.png', label: 'Page ' + pageNumber + ' image' });
      }
    }
    if (!items.length) {
      if (candidates) throw new Error('Embedded images were found, but all were smaller than ' + minSize + ' px. Lower the minimum or try PDF to Images.');
      throw new Error('No embedded raster images were found. Try PDF to Images to render whole pages instead.');
    }
    return {
      kind: 'files', items, zipName: fileBase(file.name) + '-images.zip', preview: 'image',
      meta: [{ label: 'Images found', value: String(items.length) }, { label: 'Pages scanned', value: String(doc.numPages) }],
    };
  },

  async 'pdf-inspector'(ctx) {
    const file = await requireFile(ctx);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const doc = await openDocument(bytes);
    const header = new TextDecoder('latin1').decode(bytes.slice(0, 32));
    const version = /%PDF-(\d+\.\d+)/.exec(header)?.[1] || 'Unknown';
    const info: Record<string, string> = {
      'File name': file.name,
      'File size': formatBytes(file.size),
      Pages: String(doc.getPageCount()),
      'PDF version': version,
      Title: doc.getTitle() || 'Not set',
      Author: doc.getAuthor() || 'Not set',
      Subject: doc.getSubject() || 'Not set',
      Keywords: (doc.getKeywords() || '').trim() || 'Not set',
      Creator: doc.getCreator() || 'Not set',
      Producer: doc.getProducer() || 'Not set',
      'Created': doc.getCreationDate()?.toISOString() || 'Not set',
      'Modified': doc.getModificationDate()?.toISOString() || 'Not set',
      Encrypted: 'Unknown',
    };
    try {
      const { isEncrypted } = await import('@pdfsmaller/pdf-decrypt');
      info.Encrypted = (await isEncrypted(bytes)).encrypted ? 'Yes' : 'No';
    } catch {
      info.Encrypted = 'No';
    }
    const sizes = new Set<string>();
    doc.getPages().forEach((page: any) => sizes.add(Math.round(page.getWidth()) + ' x ' + Math.round(page.getHeight()) + ' pt'));
    info['Page sizes'] = Array.from(sizes).join(', ');
    return {
      kind: 'table',
      columns: ['Property', 'Value'],
      rows: Object.entries(info),
      label: 'Document report',
      note: 'Everything above is read from the file itself. Nothing is uploaded or fingerprinted.',
      downloadName: fileBase(file.name) + '-report.csv',
    };
  },

  async 'pdf-text-editor'(ctx) {
    const { file, doc } = await loadFile(ctx);
    const text = s(ctx.values.text).replace(/\r\n?/g, '\n').trim();
    if (!text) throw new Error('Type the text you want to place on the page.');
    const pageNumbers = selectedPages(doc, s(ctx.values.pages, '1'));
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const size = Math.max(6, Math.min(72, n(ctx.values.size, 16)));
    const x = Math.max(0, n(ctx.values.x, 72));
    const top = Math.max(0, n(ctx.values.y, 120));
    const requestedWidth = Math.max(0, n(ctx.values.width, 420));
    const color = colorFromHex(s(ctx.values.color, '#111111'));
    const cover = b(ctx.values.whiteout, true);
    let edited = 0;
    for (const pageNumber of pageNumbers) {
      assertNotAborted(ctx.signal);
      ctx.progress('Editing page ' + pageNumber + ' of ' + pageNumbers.length);
      const page = doc.getPage(pageNumber - 1);
      const available = Math.max(24, page.getWidth() - x - 8);
      const maxWidth = requestedWidth > 0 ? Math.min(requestedWidth, available) : 0;
      const lines = wrapText(text, font, size, maxWidth || undefined);
      const lineHeight = size * 1.35;
      const blockHeight = (lines.length - 1) * lineHeight + size;
      const topY = page.getHeight() - top;
      if (topY - blockHeight < -4) throw new Error('That text block does not fit below the top margin on page ' + pageNumber + '. Lower the top position or font size.');
      if (cover) {
        const widest = Math.max(...lines.map((line) => font.widthOfTextAtSize(line, size)));
        const rectX = Math.max(0, x - 4);
        const rectWidth = Math.min(page.getWidth() - rectX, widest + 8);
        const rectBottom = Math.max(0, topY - blockHeight - 4);
        page.drawRectangle({ x: rectX, y: rectBottom, width: rectWidth, height: Math.min(page.getHeight() - rectBottom, blockHeight + 8), color: rgb(1, 1, 1) });
      }
      lines.forEach((line, index) => {
        page.drawText(line, {
          x,
          y: topY - size - index * lineHeight,
          size,
          font,
          color: rgb(color.r, color.g, color.b),
        });
      });
      edited += 1;
    }
    const bytes = await saveDocument(doc);
    return {
      kind: 'file', blob: pdfBlob(bytes), name: outputName(file.name, '-edited', 'pdf'), preview: 'pdf',
      meta: [
        { label: 'Pages edited', value: String(edited) },
        { label: 'Text lines', value: String(text.split('\n').length) },
        { label: 'Font size', value: String(Math.round(size)) + ' pt' },
      ],
      note: 'Text is drawn on top of the page. Cover the area first when replacing existing content; the original text layer is not reflowed or deleted.',
    };
  },

  async 'sign-pdf'(ctx) {
    const { file, doc } = await loadFile(ctx);
    const name = s(ctx.values.name);
    if (!name.trim()) throw new Error('Type your name or initials to place on the document.');
    const style = s(ctx.values.style, 'italic');
    const font = await doc.embedFont(style === 'bold' ? StandardFonts.HelveticaBold : style === 'plain' ? StandardFonts.Helvetica : StandardFonts.HelveticaOblique);
    const pageCount = doc.getPageCount();
    const pageNumber = Math.min(pageCount, Math.max(1, Math.round(n(ctx.values.page, 1))));
    const page = doc.getPage(pageNumber - 1);
    const size = 28;
    const color = colorFromHex('#0E0F10');
    const point = placement(page, s(ctx.values.position, 'bottom-right'), 48, size);
    const value = name;
    page.drawText(winAnsi(value), { x: point.x, y: point.y, size, font, color: rgb(color.r, color.g, color.b), opacity: 0.95 });
    const width = font.widthOfTextAtSize(winAnsi(value), size);
    const startX = point.align === 'right' ? point.x - width : point.align === 'center' ? point.x - width / 2 : point.x;
    page.drawLine({ start: { x: startX, y: point.y - 5 }, end: { x: startX + width, y: point.y - 5 }, thickness: 1, color: rgb(color.r, color.g, color.b), opacity: 0.6 });
    const bytes = await saveDocument(doc);
    return {
      kind: 'file', blob: pdfBlob(bytes), name: outputName(file.name, '-signed', 'pdf'), preview: 'pdf',
      meta: [{ label: 'Page', value: String(pageNumber) + ' of ' + pageCount }, { label: 'Signature', value: value }],
      note: 'This is a visible typed signature, not a cryptographic digital signature.',
    };
  },

  async 'watermark-pdf'(ctx) {
    const { file, doc } = await loadFile(ctx);
    const text = s(ctx.values.text, 'CONFIDENTIAL');
    const opacity = Math.min(0.8, Math.max(0.05, n(ctx.values.opacity, 25) / 100));
    const angle = n(ctx.values.angle, 45);
    const color = colorFromHex('#0E0F10');
    const font = await doc.embedFont(StandardFonts.HelveticaBold);
    const position = s(ctx.values.position, 'center');
    const pages = selectedPages(doc, s(ctx.values.pages, ''));
    for (const number of pages) {
      assertNotAborted(ctx.signal);
      const page = doc.getPage(number - 1);
      const size = Math.max(18, Math.min(72, Math.min(page.getWidth(), page.getHeight()) * 0.09));
      const width = font.widthOfTextAtSize(winAnsi(text), size);
      if (position === 'header' || position === 'footer') {
        const y = position === 'header' ? page.getHeight() - size - 24 : 24;
        page.drawText(winAnsi(text), { x: (page.getWidth() - width) / 2, y, size, font, color: rgb(color.r, color.g, color.b), opacity });
      } else {
        page.drawText(winAnsi(text), {
          x: (page.getWidth() - width) / 2, y: page.getHeight() / 2, size, font,
          color: rgb(color.r, color.g, color.b), opacity, rotate: degrees(angle),
        });
      }
    }
    const bytes = await saveDocument(doc);
    return {
      kind: 'file', blob: pdfBlob(bytes), name: outputName(file.name, '-watermarked', 'pdf'), preview: 'pdf',
      meta: [{ label: 'Pages stamped', value: String(pages.length) }, { label: 'Opacity', value: Math.round(opacity * 100) + '%' }],
    };
  },

  async 'page-number-pdf'(ctx) {
    const { file, doc } = await loadFile(ctx);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const size = Math.max(7, n(ctx.values.size, 10));
    const position = s(ctx.values.position, 'bottom-center');
    const format = s(ctx.values.format, 'n');
    const start = Math.round(n(ctx.values.start, 1));
    const pages = doc.getPageIndices().map((index) => index + 1);
    const total = doc.getPageCount();
    pages.forEach((number, index) => {
      const page = doc.getPage(number - 1);
      const label = start + index;
      let text = String(label);
      if (format === 'n-of-total') text = label + ' of ' + total;
      else if (format === 'page-n') text = 'Page ' + label;
      const point = placement(page, position, 28, size);
      const width = font.widthOfTextAtSize(text, size);
      const x = point.align === 'right' ? point.x - width : point.align === 'center' ? point.x - width / 2 : point.x;
      page.drawText(text, { x, y: point.y, size, font, color: rgb(0.15, 0.15, 0.15) });
    });
    const bytes = await saveDocument(doc);
    return {
      kind: 'file', blob: pdfBlob(bytes), name: outputName(file.name, '-numbered', 'pdf'), preview: 'pdf',
      meta: [{ label: 'Pages numbered', value: String(pages.length) }, { label: 'Starts at', value: String(start) }],
    };
  },

  async 'header-footer-pdf'(ctx) {
    const { file, doc } = await loadFile(ctx);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const size = Math.max(7, n(ctx.values.size, 9));
    const header = s(ctx.values.header);
    const footer = s(ctx.values.footer);
    if (!header && !footer) throw new Error('Add a header or footer text first.');
    const margin = Math.max(8, Math.min(90, n(ctx.values.margin, 28)));
    const pages = doc.getPageIndices().map((index) => index + 1);
    for (const number of pages) {
      const page = doc.getPage(number - 1);
      if (header) {
        const text = header.replace(/\{page\}/gi, String(number)).replace(/\{pages\}/gi, String(doc.getPageCount()));
        const width = font.widthOfTextAtSize(winAnsi(text), size);
        page.drawText(winAnsi(text), { x: (page.getWidth() - width) / 2, y: page.getHeight() - size - margin, size, font, color: rgb(0.25, 0.25, 0.25) });
        page.drawLine({ start: { x: margin, y: page.getHeight() - size - margin - 6 }, end: { x: page.getWidth() - margin, y: page.getHeight() - size - margin - 6 }, thickness: 0.5, color: rgb(0.8, 0.8, 0.8) });
      }
      if (footer) {
        const text = footer.replace(/\{page\}/gi, String(number)).replace(/\{pages\}/gi, String(doc.getPageCount()));
        const width = font.widthOfTextAtSize(winAnsi(text), size);
        page.drawText(winAnsi(text), { x: (page.getWidth() - width) / 2, y: margin, size, font, color: rgb(0.25, 0.25, 0.25) });
      }
    }
    const bytes = await saveDocument(doc);
    return {
      kind: 'file', blob: pdfBlob(bytes), name: outputName(file.name, '-header-footer', 'pdf'), preview: 'pdf',
      meta: [{ label: 'Pages', value: String(pages.length) }, { label: 'Tokens', value: '{page} and {pages} supported' }],
    };
  },

  async 'add-date-to-pdf'(ctx) {
    const { file, doc } = await loadFile(ctx);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const size = 10;
    const format = s(ctx.values.format, 'long');
    const raw = s(ctx.values.date);
    if (!raw) throw new Error('Choose a date to stamp.');
    const [year, month, day] = raw.split('-').map(Number);
    const chosen = new Date(year, (month || 1) - 1, day || 1);
    if (Number.isNaN(chosen.getTime())) throw new Error('That date could not be read.');
    const pad = (value: number) => String(value).padStart(2, '0');
    const value = format === 'iso'
      ? year + '-' + pad(month) + '-' + pad(day)
      : format === 'short'
        ? pad(day) + '/' + pad(month) + '/' + year
        : chosen.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    const pages = doc.getPageIndices().map((index) => index + 1);
    for (const number of pages) {
      const page = doc.getPage(number - 1);
      const point = placement(page, s(ctx.values.position, 'top-right'), 28, size);
      const width = font.widthOfTextAtSize(value, size);
      const x = point.align === 'right' ? point.x - width : point.align === 'center' ? point.x - width / 2 : point.x;
      page.drawText(value, { x, y: point.y, size, font, color: rgb(0.2, 0.2, 0.2) });
    }
    const bytes = await saveDocument(doc);
    return {
      kind: 'file', blob: pdfBlob(bytes), name: outputName(file.name, '-dated', 'pdf'), preview: 'pdf',
      meta: [{ label: 'Date stamped', value: value }, { label: 'Pages', value: String(pages.length) }],
    };
  },

  async 'bates-numbering-pdf'(ctx) {
    const { file, doc } = await loadFile(ctx);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const size = 10;
    const prefix = s(ctx.values.prefix, 'DOC-');
    const start = Math.round(n(ctx.values.start, 1));
    const digits = Math.min(10, Math.max(1, Math.round(n(ctx.values.digits, 6))));
    const pages = doc.getPageIndices().map((index) => index + 1);
    pages.forEach((number, index) => {
      const label = prefix + String(start + index).padStart(digits, '0');
      const page = doc.getPage(number - 1);
      const point = placement(page, s(ctx.values.position, 'bottom-right'), 28, size);
      const width = font.widthOfTextAtSize(label, size);
      const x = point.align === 'right' ? point.x - width : point.align === 'center' ? point.x - width / 2 : point.x;
      page.drawText(label, { x, y: point.y, size, font, color: rgb(0.1, 0.1, 0.1) });
    });
    const bytes = await saveDocument(doc);
    return {
      kind: 'file', blob: pdfBlob(bytes), name: outputName(file.name, '-bates', 'pdf'), preview: 'pdf',
      meta: [{ label: 'First label', value: prefix + String(start).padStart(digits, '0') }, { label: 'Last label', value: prefix + String(start + pages.length - 1).padStart(digits, '0') }],
    };
  },
};

async function imageToCanvas(image: any): Promise<HTMLCanvasElement | null> {
  const { newCanvas } = await import('../util');
  if (!image) return null;
  if (typeof ImageBitmap !== 'undefined' && (image instanceof ImageBitmap || image.bitmap instanceof ImageBitmap)) {
    const bitmap = image instanceof ImageBitmap ? image : image.bitmap;
    const canvas = newCanvas(bitmap.width, bitmap.height);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
    return canvas;
  }
  const width = Number(image.width || image.w);
  const height = Number(image.height || image.h);
  if (!width || !height) return null;
  const canvas = newCanvas(width, height);
  const ctx = canvas.getContext('2d')!;
  if (typeof ImageData !== 'undefined' && image instanceof ImageData) {
    ctx.putImageData(image, 0, 0);
    return canvas;
  }
  const data: Uint8Array | Uint8ClampedArray | undefined = image.data || image.bitmap?.data;
  if (!data) return null;
  const kind = image.kind ?? 3;
  const output = ctx.createImageData(width, height);
  if (kind === 1) {
    const rowBytes = Math.ceil(width / 8);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const bit = (data[y * rowBytes + (x >> 3)] >> (7 - (x & 7))) & 1;
        const value = bit ? 0 : 255;
        const offset = (y * width + x) * 4;
        output.data[offset] = value;
        output.data[offset + 1] = value;
        output.data[offset + 2] = value;
        output.data[offset + 3] = 255;
      }
    }
  } else if (kind === 2) {
    for (let i = 0; i < width * height; i += 1) {
      output.data[i * 4] = data[i * 3];
      output.data[i * 4 + 1] = data[i * 3 + 1];
      output.data[i * 4 + 2] = data[i * 3 + 2];
      output.data[i * 4 + 3] = 255;
    }
  } else {
    for (let i = 0; i < width * height; i += 1) {
      output.data[i * 4] = data[i * 4];
      output.data[i * 4 + 1] = data[i * 4 + 1];
      output.data[i * 4 + 2] = data[i * 4 + 2];
      output.data[i * 4 + 3] = data[i * 4 + 3] ?? 255;
    }
  }
  ctx.putImageData(output, 0, 0);
  return canvas;
}