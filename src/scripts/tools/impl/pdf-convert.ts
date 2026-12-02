/* PDF conversion engines: PDF to Office, Office to PDF, images, text and markup. */
import type { Metric, RunContext, RunResult } from '../../../lib/tools/types';
import {
  PDFDocument, StandardFonts, rgb,
  openDocument, saveDocument, pdfBlob, winAnsi, wrapText, colorFromHex, textByPage,
} from './pdf-core';
import {
  abortIfNeeded, canvasToBlob, fileBase, formatBytes, imageFromBlob,
  newCanvas, outputName, parseRanges,
} from '../util';
import { buildDocx, buildPptx, buildXlsx, cleanXmlText } from '../ooxml';
import { unzip, textFile } from '../zip';
const s = (value: unknown, fallback = ''): string => (value === undefined || value === null ? fallback : String(value));
const n = (value: unknown, fallback = 0): number => {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  return Number.isFinite(parsed) ? parsed : fallback;
};
const b = (value: unknown, fallback = false): boolean => (typeof value === 'boolean' ? value : value === 'true' ? true : value === 'false' ? false : fallback);

const A4: [number, number] = [595.28, 841.89];
const LETTER: [number, number] = [612, 792];
const PAGE_SIZES: Record<string, [number, number]> = { a4: A4, letter: LETTER, legal: [612, 1008], a5: [419.53, 595.28] };

export function decodeXml(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

type BlockType = 'title' | 'heading1' | 'heading2' | 'paragraph' | 'quote' | 'code' | 'pagebreak';
interface Block { type: BlockType; text: string }

async function renderBlocks(blocks: Block[], options: { pageSize?: string; marginMm?: number; fontSize?: number } = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setProducer('HateMyPDF');
  doc.setCreator('HateMyPDF');
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const italic = await doc.embedFont(StandardFonts.HelveticaOblique);
  const mono = await doc.embedFont(StandardFonts.Courier);
  const [pageWidth, pageHeight] = PAGE_SIZES[options.pageSize || 'a4'] || A4;
  const margin = Math.max(18, Math.min(90, (options.marginMm ?? 18) * 72 / 25.4));
  const baseSize = Math.max(7, options.fontSize ?? 11);
  let page = doc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;
  const maxWidth = pageWidth - margin * 2;

  const newPage = () => {
    page = doc.addPage([pageWidth, pageHeight]);
    y = pageHeight - margin;
  };
  const ensure = (height: number) => {
    if (y - height < margin) newPage();
  };
  const writeLines = (lines: string[], font: any, size: number, lineHeight: number, color = { r: 0.1, g: 0.1, b: 0.1 }, indent = 0) => {
    for (const line of lines) {
      ensure(lineHeight);
      page.drawText(winAnsi(line), { x: margin + indent, y: y - size, size, font, color: rgb(color.r, color.g, color.b) });
      y -= lineHeight;
    }
  };

  for (const block of blocks) {
    if (block.type === 'pagebreak') {
      newPage();
      continue;
    }
    const text = block.text.trim();
    if (!text && block.type !== 'code') {
      y -= baseSize * 0.6;
      continue;
    }
    if (block.type === 'title') {
      y -= 10;
      writeLines(wrapText(text, bold, baseSize * 2.1, maxWidth), bold, baseSize * 2.1, baseSize * 2.5, { r: 0.05, g: 0.05, b: 0.05 });
      y -= 8;
    } else if (block.type === 'heading1') {
      y -= 10;
      writeLines(wrapText(text, bold, baseSize * 1.55, maxWidth), bold, baseSize * 1.55, baseSize * 1.9, { r: 0.05, g: 0.05, b: 0.05 });
      y -= 4;
    } else if (block.type === 'heading2') {
      y -= 6;
      writeLines(wrapText(text, bold, baseSize * 1.25, maxWidth), bold, baseSize * 1.25, baseSize * 1.6);
      y -= 2;
    } else if (block.type === 'quote') {
      writeLines(wrapText(text, italic, baseSize, maxWidth - 20), italic, baseSize, baseSize * 1.5, { r: 0.3, g: 0.3, b: 0.3 }, 20);
      y -= 4;
    } else if (block.type === 'code') {
      const lines = text.split(/\r?\n/).flatMap((line) => wrapText(line || ' ', mono, baseSize * 0.88, maxWidth));
      ensure(lines.length * baseSize * 1.35);
      const top = y;
      writeLines(lines, mono, baseSize * 0.88, baseSize * 1.35, { r: 0.15, g: 0.15, b: 0.15 }, 6);
      page.drawRectangle({ x: margin, y: y - 4, width: maxWidth, height: top - y + 4, color: rgb(0.96, 0.97, 0.96), opacity: 0.65 });
      y -= 6;
    } else {
      writeLines(wrapText(text, regular, baseSize, maxWidth), regular, baseSize, baseSize * 1.55);
      y -= baseSize * 0.55;
    }
  }
  return saveDocument(doc);
}

function blocksFromPlainText(text: string, heading = false): Block[] {
  const blocks: Block[] = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    blocks.push({ type: heading ? 'heading1' : 'paragraph', text: line });
  }
  return blocks;
}

function markdownBlocks(markdown: string): Block[] {
  const blocks: Block[] = [];
  const lines = String(markdown || '').replace(/\r\n/g, '\n').split('\n');
  let inCode = false;
  let code: string[] = [];
  let paragraph: string[] = [];
  const flushParagraph = () => {
    if (paragraph.length) {
      blocks.push({ type: 'paragraph', text: paragraph.join(' ') });
      paragraph = [];
    }
  };
  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      if (inCode) {
        blocks.push({ type: 'code', text: code.join('\n') });
        code = [];
        inCode = false;
      } else {
        flushParagraph();
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      code.push(line);
      continue;
    }
    if (/^\s*$/.test(line)) {
      flushParagraph();
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      flushParagraph();
      const level = heading[1].length;
      blocks.push({ type: level === 1 ? 'title' : level === 2 ? 'heading1' : 'heading2', text: inlineMarkdown(heading[2]) });
      continue;
    }
    if (/^\s*[-*+]\s+/.test(line)) {
      flushParagraph();
      blocks.push({ type: 'paragraph', text: '- ' + inlineMarkdown(line.replace(/^\s*[-*+]\s+/, '')) });
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      flushParagraph();
      blocks.push({ type: 'quote', text: inlineMarkdown(line.replace(/^\s*>\s?/, '')) });
      continue;
    }
    paragraph.push(inlineMarkdown(line.trim()));
  }
  if (inCode && code.length) blocks.push({ type: 'code', text: code.join('\n') });
  flushParagraph();
  return blocks;
}

function inlineMarkdown(value: string): string {
  return value
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/~~(.*?)~~/g, '$1');
}

function htmlBlocks(html: string): Block[] {
  const blocks: Block[] = [];
  if (typeof DOMParser === 'undefined') return blocksFromPlainText(html.replace(/<[^>]+>/g, ' '));
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,noscript,template').forEach((node) => node.remove());
  const walk = (node: Element) => {
    for (const child of Array.from(node.children)) {
      const tag = child.tagName.toLowerCase();
      if (/^h[1-6]$/.test(tag)) {
        blocks.push({ type: tag === 'h1' ? 'title' : tag === 'h2' ? 'heading1' : 'heading2', text: (child.textContent || '').trim() });
        continue;
      }
      if (tag === 'p' || tag === 'li' || tag === 'blockquote') {
        const text = (child.textContent || '').replace(/\s+/g, ' ').trim();
        if (text) blocks.push({ type: tag === 'blockquote' ? 'quote' : 'paragraph', text });
        continue;
      }
      if (tag === 'pre' || tag === 'code') {
        const text = (child.textContent || '').trim();
        if (text) blocks.push({ type: 'code', text });
        continue;
      }
      if (tag === 'br') {
        blocks.push({ type: 'paragraph', text: '' });
        continue;
      }
      walk(child);
    }
  };
  walk(doc.body);
  if (!blocks.length) {
    const text = (doc.body.textContent || '').replace(/\n{2,}/g, '\n\n').trim();
    if (text) blocks.push(...blocksFromPlainText(text));
  }
  return blocks;
}

function pageMetrics(count: number, before: number, after: number): Metric[] {
  return [
    { label: 'Pages', value: String(count) },
    { label: 'Source size', value: formatBytes(before) },
    { label: 'Output size', value: formatBytes(after) },
  ];
}

function htmlDocument(title: string, body: string): string {
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' + cleanXmlText(title) + '</title><style>' +
    ':root{color-scheme:light}*{box-sizing:border-box}body{margin:0;padding:40px 20px;background:#f4f5f4;color:#0E0F10;font:16px/1.65 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}' +
    'main{max-width:820px;margin:0 auto}.page{background:#fff;border:1px solid #d8dad8;border-radius:10px;padding:36px 40px;margin-bottom:20px}' +
    '.page-label{font:600 11px/1 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.12em;text-transform:uppercase;color:#0d6e38;margin-bottom:18px}' +
    'p{margin:0 0 12px;white-space:pre-wrap}@media(max-width:600px){body{padding:16px 10px}.page{padding:20px 18px}}</style></head><body><main>' + body + '</main></body></html>';
}

export const convertRunners: Record<string, (ctx: RunContext) => Promise<RunResult>> = {
  async 'pdf-to-txt'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose a PDF file first.');
    const pages = await textByPage(file, ctx.signal, ctx.progress, b(ctx.values.layout, false));
    const chunks = pages.map((lines, index) => '--- Page ' + (index + 1) + ' ---\n' + lines.join('\n'));
    const text = chunks.join('\n\n').trim();
    const words = text.split(/\s+/).filter(Boolean).length;
    return {
      kind: 'text', text: text || 'No selectable text was found in this PDF. It may be a scanned document.',
      label: 'Extracted text',
      downloadName: outputName(file.name, '', 'txt'), mime: 'text/plain',
      meta: [
        { label: 'Pages read', value: String(pages.length) },
        { label: 'Words', value: String(words) },
        { label: 'Characters', value: String(text.length) },
      ],
      note: text ? 'Check the text before publishing. Tables and multi-column layouts may need manual cleanup.' : 'Scanned pages need OCR, which this tool does not perform.',
    };
  },

  async 'pdf-to-images'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose a PDF file first.');
    const requestedFormat = s(ctx.values.format, 'image/png');
    const format = requestedFormat === 'jpg' || requestedFormat === 'image/jpeg' ? 'jpg' : requestedFormat === 'webp' ? 'webp' : 'png';
    const scale = Math.max(1, Math.min(3, n(ctx.values.scale, 2)));
    const dpi = Math.round(scale * 72);
    const quality = Math.max(0.6, Math.min(1, n(ctx.values.quality, 92) / 100));
    const { openPdf, renderPdfPage } = await import('../util');
    const doc = await openPdf(file);
    const pages = parseRanges(s(ctx.values.pages, ''), doc.numPages);
    const items: { blob: Blob; name: string; label?: string }[] = [];
    for (let index = 0; index < pages.length; index += 1) {
      abortIfNeeded(ctx.signal);
      const pageNumber = pages[index];
      ctx.progress('Rendering page ' + pageNumber + ' (' + (index + 1) + ' of ' + pages.length + ')');
      const page = await doc.getPage(pageNumber);
      const canvas = await renderPdfPage(page, scale);
      const mime = format === 'jpg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png';
      const blob = await canvasToBlob(canvas, mime, quality);
      items.push({ blob, name: fileBase(file.name) + '-page-' + pageNumber + '.' + format, label: 'Page ' + pageNumber });
    }
    const meta: Metric[] = [
      { label: 'Pages exported', value: String(items.length) },
      { label: 'Resolution', value: dpi + ' DPI (' + scale + 'x)' },
      { label: 'Format', value: format.toUpperCase() },
    ];
    if (items.length === 1) return { kind: 'file', blob: items[0].blob, name: items[0].name, preview: 'image', meta };
    return { kind: 'files', items, zipName: fileBase(file.name) + '-pages.zip', preview: 'image', meta };
  },

  async 'pdf-to-jpg'(ctx) {
    ctx.values.format = 'jpg';
    return convertRunners['pdf-to-images'](ctx);
  },

  async 'pdf-to-png'(ctx) {
    ctx.values.format = 'png';
    return convertRunners['pdf-to-images'](ctx);
  },

  async 'pdf-to-webp'(ctx) {
    ctx.values.format = 'webp';
    return convertRunners['pdf-to-images'](ctx);
  },

  async 'pdf-to-word'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose a PDF file first.');
    const pages = await textByPage(file, ctx.signal, ctx.progress);
    const requested = s(ctx.values.pages).trim();
    const selected = parseRanges(requested, pages.length);
    if (!selected.length) throw new Error('Those page numbers are outside this document.');
    const blocks: { type: 'heading1' | 'paragraph' | 'pagebreak'; text?: string }[] = [];
    selected.forEach((pageNumber, index) => {
      const lines = pages[pageNumber - 1] || [];
      blocks.push({ type: 'heading1', text: 'Page ' + pageNumber });
      if (!lines.length) blocks.push({ type: 'paragraph', text: '(This page contains no selectable text.)' });
      lines.forEach((line) => blocks.push({ type: 'paragraph', text: line }));
      if (index < selected.length - 1) blocks.push({ type: 'pagebreak' });
    });
    const blob = buildDocx(blocks as any);
    return {
      kind: 'file', blob, name: outputName(file.name, '', 'docx'), preview: 'none',
      meta: pageMetrics(selected.length, file.size, blob.size),
      note: 'Each selected page becomes an editable Word page. Layout, images and tables are simplified to text.',
    };
  },

  async 'pdf-to-excel'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose a PDF file first.');
    const pages = await textByPage(file, ctx.signal, ctx.progress);
    const mode = s(ctx.values.mode, 'gaps');
    const rows: { value: string | number; bold?: boolean }[][] = [];
    pages.forEach((lines, pageIndex) => {
      const cells = mode === 'lines'
        ? lines.map((line) => [{ value: line.trim() }]).filter((row) => row[0].value)
        : lines.map((line) => line.split(/\s{2,}/).map((cell) => ({ value: cell.trim() })).filter((cell) => cell.value));
      rows.push([{ value: 'Page ' + (pageIndex + 1), bold: true }]);
      if (!cells.length) rows.push([{ value: 'No selectable text on this page.' }]);
      cells.forEach((row) => rows.push(row.length ? row : [{ value: '' }]));
      rows.push([]);
    });
    const blob = buildXlsx([{ name: 'Extracted text', rows }]);
    return {
      kind: 'file', blob, name: outputName(file.name, '', 'xlsx'), preview: 'none',
      meta: pageMetrics(pages.length, file.size, blob.size),
      note: mode === 'lines'
        ? 'Every extracted line becomes one spreadsheet row. Complex tables may need adjustment in your spreadsheet app.'
        : 'Columns are inferred from runs of two or more spaces. Complex tables may need adjustment in your spreadsheet app.',
    };
  },

  async 'pdf-to-ppt'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose a PDF file first.');
    const pages = await textByPage(file, ctx.signal, ctx.progress);
    const slides: { title: string; lines: string[] }[] = [];
    pages.forEach((lines, index) => {
      const clean = lines.map((line) => line.trim()).filter(Boolean);
      const title = clean[0] ? clean[0].slice(0, 70) : 'Page ' + (index + 1);
      const body = clean[0] ? clean.slice(1) : [];
      if (!body.length) {
        slides.push({ title, lines: ['Page ' + (index + 1)] });
        return;
      }
      for (let start = 0; start < body.length; start += 8) {
        slides.push({ title: start === 0 ? title : title + ' (continued)', lines: body.slice(start, start + 8) });
      }
    });
    const blob = buildPptx(slides);
    return {
      kind: 'file', blob, name: outputName(file.name, '', 'pptx'), preview: 'none',
      meta: [
        { label: 'PDF pages', value: String(pages.length) },
        { label: 'Slides created', value: String(slides.length) },
        { label: 'Output size', value: formatBytes(blob.size) },
      ],
      note: 'Each PDF page becomes at least one slide. Text is editable in PowerPoint, Keynote or Google Slides.',
    };
  },

  async 'pdf-to-html'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose a PDF file first.');
    const pages = await textByPage(file, ctx.signal, ctx.progress);
    const sections = pages.map((lines, index) =>
      '<section class="page"><div class="page-label">Page ' + (index + 1) + '</div>' +
      (lines.length ? lines.map((line) => '<p>' + cleanXmlText(line) + '</p>').join('') : '<p>(No selectable text on this page.)</p>') +
      '</section>',
    ).join('');
    const html = htmlDocument(fileBase(file.name), sections);
    return {
      kind: 'html', html, label: 'HTML preview',
      downloadName: outputName(file.name, '', 'html'), mime: 'text/html',
      meta: pageMetrics(pages.length, file.size, html.length),
      note: 'Text is wrapped in simple, semantic paragraphs. Styling is self-contained and works offline.',
    };
  },

  async 'word-to-pdf'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose a DOCX file first.');
    ctx.progress('Unpacking the document');
    const archive = await unzip(await file.arrayBuffer());
    const xml = textFile(archive, 'word/document.xml');
    const blocks: Block[] = [];
    const paragraphPattern = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
    let match: RegExpExecArray | null;
    while ((match = paragraphPattern.exec(xml))) {
      const inner = match[1];
      const texts: string[] = [];
      const textPattern = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g;
      let textMatch: RegExpExecArray | null;
      while ((textMatch = textPattern.exec(inner))) texts.push(decodeXml(textMatch[1]));
      const value = texts.join('');
      const style = /<w:pStyle w:val="([^"]+)"/.exec(inner)?.[1] || '';
      if (/Heading1|Title/i.test(style)) blocks.push({ type: /Title/i.test(style) ? 'title' : 'heading1', text: value });
      else if (/Heading2/i.test(style)) blocks.push({ type: 'heading2', text: value });
      else if (/ListParagraph/i.test(style)) blocks.push({ type: 'paragraph', text: '- ' + value });
      else blocks.push({ type: 'paragraph', text: value });
    }
    if (!blocks.length) throw new Error('No readable text was found in this DOCX file.');
    ctx.progress('Laying out pages');
    const bytes = await renderBlocks(blocks, { pageSize: s(ctx.values.size, 'a4'), marginMm: n(ctx.values.margin, 18) });
    const blob = pdfBlob(bytes);
    return {
      kind: 'file', blob, name: outputName(file.name, '', 'pdf'), preview: 'pdf',
      meta: [{ label: 'Paragraphs', value: String(blocks.length) }, { label: 'Output size', value: formatBytes(blob.size) }],
      note: 'Text, headings and lists are converted. Images, columns and complex tables are not reproduced.',
    };
  },

  async 'excel-to-pdf'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an XLSX file first.');
    ctx.progress('Unpacking the workbook');
    const archive = await unzip(await file.arrayBuffer());
    const sharedXml = archive['xl/sharedStrings.xml'] ? textFile(archive, 'xl/sharedStrings.xml') : '';
    const shared: string[] = [];
    const stringPattern = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
    let stringMatch: RegExpExecArray | null;
    while ((stringMatch = stringPattern.exec(sharedXml))) {
      const parts: string[] = [];
      const textPattern = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
      let textMatch: RegExpExecArray | null;
      while ((textMatch = textPattern.exec(stringMatch[1]))) parts.push(decodeXml(textMatch[1]));
      shared.push(parts.join(''));
    }
    const sheetName = Object.keys(archive).filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name)).sort()[0];
    if (!sheetName) throw new Error('This workbook has no readable worksheet.');
    const sheetXml = textFile(archive, sheetName);
    const rows: string[][] = [];
    const rowPattern = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
    let rowMatch: RegExpExecArray | null;
    while ((rowMatch = rowPattern.exec(sheetXml))) {
      const row: string[] = [];
      const cellPattern = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
      let cellMatch: RegExpExecArray | null;
      while ((cellMatch = cellPattern.exec(rowMatch[1]))) {
        const attrs = cellMatch[1];
        const inner = cellMatch[2];
        const type = /t="([^"]+)"/.exec(attrs)?.[1] || '';
        let value = '';
        if (type === 'inlineStr') {
          const inline = /<t\b[^>]*>([\s\S]*?)<\/t>/.exec(inner);
          value = inline ? decodeXml(inline[1]) : '';
        } else {
          const raw = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner);
          value = raw ? decodeXml(raw[1]) : '';
          if (type === 's') value = shared[Number(value)] ?? '';
        }
        row.push(value);
      }
      if (row.some((cell) => cell.trim())) rows.push(row);
    }
    if (!rows.length) throw new Error('No cell data was found in the first worksheet.');
    const columns = Math.max(...rows.map((row) => row.length));
    const blocks: Block[] = rows.map((row) => ({ type: 'paragraph', text: row.concat(Array(columns - row.length).fill('')).join('   |   ') }));
    ctx.progress('Laying out pages');
    const bytes = await renderBlocks(blocks, { pageSize: s(ctx.values.size, 'a4'), marginMm: 12 });
    const blob = pdfBlob(bytes);
    return {
      kind: 'file', blob, name: outputName(file.name, '', 'pdf'), preview: 'pdf',
      meta: [{ label: 'Rows', value: String(rows.length) }, { label: 'Columns', value: String(columns) }, { label: 'Output size', value: formatBytes(blob.size) }],
      note: 'Only the first worksheet is converted. Wide sheets are laid out as pipe-separated rows to stay readable.',
    };
  },

  async 'ppt-to-pdf'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose a PPTX file first.');
    ctx.progress('Unpacking the presentation');
    const archive = await unzip(await file.arrayBuffer());
    const slideFiles = Object.keys(archive).filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name)).sort((a, b) => {
      const na = Number(a.match(/slide(\d+)\.xml/)?.[1] || 0);
      const nb = Number(b.match(/slide(\d+)\.xml/)?.[1] || 0);
      return na - nb;
    });
    if (!slideFiles.length) throw new Error('No slides were found in this PPTX file.');
    const blocks: Block[] = [];
    slideFiles.forEach((name, index) => {
      const xml = textFile(archive, name);
      const texts: string[] = [];
      const textPattern = /<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g;
      let match: RegExpExecArray | null;
      while ((match = textPattern.exec(xml))) texts.push(decodeXml(match[1]));
      const clean = texts.map((text) => text.trim()).filter(Boolean);
      if (index) blocks.push({ type: 'pagebreak' });
      blocks.push({ type: 'heading1', text: clean[0] || 'Slide ' + (index + 1) });
      clean.slice(1).forEach((line) => blocks.push({ type: 'paragraph', text: line }));
    });
    const bytes = await renderBlocks(blocks, { pageSize: s(ctx.values.size, 'a4'), marginMm: 16 });
    const blob = pdfBlob(bytes);
    return {
      kind: 'file', blob, name: outputName(file.name, '', 'pdf'), preview: 'pdf',
      meta: [{ label: 'Slides', value: String(slideFiles.length) }, { label: 'Output size', value: formatBytes(blob.size) }],
      note: 'Slide text is converted to a readable document. Images, charts and speaker notes are not included.',
    };
  },

  async 'html-to-pdf'(ctx) {
    const html = s(ctx.values.input);
    if (!html.trim()) throw new Error('Paste some HTML first.');
    const blocks = htmlBlocks(html);
    if (!blocks.length) throw new Error('No readable content was found in this HTML.');
    const bytes = await renderBlocks(blocks, { pageSize: s(ctx.values.size, 'a4'), marginMm: 18 });
    const blob = pdfBlob(bytes);
    return {
      kind: 'file', blob, name: 'hatemypdf-html.pdf', preview: 'pdf',
      meta: [{ label: 'Blocks', value: String(blocks.length) }, { label: 'Output size', value: formatBytes(blob.size) }],
      note: 'HTML is converted to clean text blocks. External stylesheets, scripts and remote images are ignored.',
    };
  },

  async 'markdown-to-pdf'(ctx) {
    const source = s(ctx.values.input);
    if (!source.trim()) throw new Error('Paste some Markdown first.');
    const blocks = markdownBlocks(source);
    if (!blocks.length) throw new Error('This Markdown has no readable content.');
    const bytes = await renderBlocks(blocks, { pageSize: s(ctx.values.size, 'a4'), marginMm: 18, fontSize: 11 });
    const blob = pdfBlob(bytes);
    return {
      kind: 'file', blob, name: 'hatemypdf-markdown.pdf', preview: 'pdf',
      meta: [{ label: 'Blocks', value: String(blocks.length) }, { label: 'Output size', value: formatBytes(blob.size) }],
      note: 'Headings, lists, quotes and fenced code blocks are preserved as formatting. Inline images are skipped.',
    };
  },

  async 'text-to-pdf'(ctx) {
    const text = s(ctx.values.input);
    if (!text.trim()) throw new Error('Paste some text to convert.');
    const blocks: Block[] = [];
    const lines = text.replace(/\r\n/g, '\n').split('\n');
    lines.forEach((line) => blocks.push({ type: 'paragraph', text: line }));
    const bytes = await renderBlocks(blocks, { pageSize: s(ctx.values.size, 'a4'), marginMm: 18, fontSize: 11 });
    const blob = pdfBlob(bytes);
    return {
      kind: 'file', blob, name: 'hatemypdf-text.pdf', preview: 'pdf',
      meta: [{ label: 'Lines', value: String(lines.length) }, { label: 'Output size', value: formatBytes(blob.size) }],
    };
  },

  async 'images-to-pdf'(ctx) {
    if (!ctx.files.length) throw new Error('Add at least one image.');
    const doc = await PDFDocument.create();
    doc.setProducer('HateMyPDF');
    const pageSizeName = s(ctx.values.size, 'fit');
    const orientation = s(ctx.values.orientation, 'auto');
    const placement = s(ctx.values.placement, 'contain');
    const margin = Math.max(0, n(ctx.values.margin, 18));
    const quality = Math.min(100, Math.max(40, n(ctx.values.quality, 90))) / 100;
    for (let index = 0; index < ctx.files.length; index += 1) {
      abortIfNeeded(ctx.signal);
      ctx.progress('Placing image ' + (index + 1) + ' of ' + ctx.files.length);
      const file = ctx.files[index];
      const image = await imageFromBlob(file);
      const canvas = newCanvas(image.naturalWidth, image.naturalHeight);
      const context = canvas.getContext('2d')!;
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0);
      const blob = await canvasToBlob(canvas, 'image/jpeg', quality);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const embedded = await doc.embedJpg(bytes);
      let pageWidth: number;
      let pageHeight: number;
      if (pageSizeName === 'fit') {
        pageWidth = embedded.width * 72 / 96 + margin * 2;
        pageHeight = embedded.height * 72 / 96 + margin * 2;
      } else {
        const base = PAGE_SIZES[pageSizeName] || A4;
        const portrait = embedded.height >= embedded.width;
        pageWidth = portrait ? base[0] : base[1];
        pageHeight = portrait ? base[1] : base[0];
      }
      if (orientation === 'portrait' && pageWidth > pageHeight) [pageWidth, pageHeight] = [pageHeight, pageWidth];
      if (orientation === 'landscape' && pageHeight > pageWidth) [pageWidth, pageHeight] = [pageHeight, pageWidth];
      const page = doc.addPage([pageWidth, pageHeight]);
      if (placement === 'cover') {
        const scale = Math.max((pageWidth - margin * 2) / embedded.width, (pageHeight - margin * 2) / embedded.height);
        const width = embedded.width * scale;
        const height = embedded.height * scale;
        page.drawImage(embedded, { x: (pageWidth - width) / 2, y: (pageHeight - height) / 2, width, height });
      } else {
        const scale = Math.min((pageWidth - margin * 2) / embedded.width, (pageHeight - margin * 2) / embedded.height);
        const width = embedded.width * scale;
        const height = embedded.height * scale;
        page.drawImage(embedded, { x: (pageWidth - width) / 2, y: (pageHeight - height) / 2, width, height, opacity: 1 });
      }
    }
    const bytes = await saveDocument(doc);
    const total = ctx.files.reduce((sum, file) => sum + file.size, 0);
    return {
      kind: 'file', blob: pdfBlob(bytes), name: 'hatemypdf-images.pdf', preview: 'pdf',
      meta: [
        { label: 'Images', value: String(ctx.files.length) },
        { label: 'Pages', value: String(doc.getPageCount()) },
        { label: 'PDF size', value: formatBytes(bytes.length) },
        { label: 'Source size', value: formatBytes(total) },
      ],
    };
  },

};

export { renderBlocks, htmlBlocks, markdownBlocks, blocksFromPlainText };