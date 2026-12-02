/* Additional PDF assembly tools. */
import type { RunContext, RunResult, Metric } from '../../../lib/tools/types';
import { PDFDocument } from 'pdf-lib';
import { openDocument, saveDocument, pdfBlob, assertNotAborted } from './pdf-core';
import { fileBase, formatBytes, parseRanges } from '../util';

const s = (value: unknown, fallback = ''): string => (value === undefined || value === null ? fallback : String(value));
const n = (value: unknown, fallback = 0): number => {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  return Number.isFinite(parsed) ? parsed : fallback;
};

export const pdfExtraRunners: Record<string, (ctx: RunContext) => Promise<RunResult>> = {
  async 'pdf-n-up'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose a PDF first.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const source = await openDocument(bytes);
    const total = source.getPageCount();
    const selected = parseRanges(s(ctx.values.pages), total);
    const perSheet = Math.round(n(ctx.values.perSheet, 4));
    const layout: Record<number, { cols: number; rows: number; width: number; height: number }> = {
      2: { cols: 2, rows: 1, width: 842, height: 595 },
      4: { cols: 2, rows: 2, width: 595, height: 842 },
      6: { cols: 2, rows: 3, width: 595, height: 842 },
      9: { cols: 3, rows: 3, width: 1191, height: 842 },
    };
    const grid = layout[perSheet];
    if (!grid) throw new Error('Choose 2, 4, 6 or 9 pages per sheet.');
    const margin = Math.max(0, Math.min(60, n(ctx.values.margin, 24)));
    const gap = Math.max(0, Math.min(40, n(ctx.values.gap, 12)));
    const cellWidth = (grid.width - margin * 2 - gap * (grid.cols - 1)) / grid.cols;
    const cellHeight = (grid.height - margin * 2 - gap * (grid.rows - 1)) / grid.rows;
    const output = await PDFDocument.create();
    const sourcePages = selected.map((pageNumber) => source.getPage(pageNumber - 1));
    const embedded = await output.embedPages(sourcePages);
    for (let start = 0; start < embedded.length; start += perSheet) {
      assertNotAborted(ctx.signal);
      ctx.progress('Building sheet ' + (Math.floor(start / perSheet) + 1));
      const sheet = output.addPage([grid.width, grid.height]);
      for (let index = 0; index < perSheet && start + index < embedded.length; index += 1) {
        const page = embedded[start + index];
        const column = index % grid.cols;
        const row = Math.floor(index / grid.cols);
        const scale = Math.min(cellWidth / page.width, cellHeight / page.height);
        const drawWidth = page.width * scale;
        const drawHeight = page.height * scale;
        const cellX = margin + column * (cellWidth + gap);
        const cellY = grid.height - margin - (row + 1) * cellHeight - row * gap;
        sheet.drawPage(page, {
          x: cellX + (cellWidth - drawWidth) / 2,
          y: cellY + (cellHeight - drawHeight) / 2,
          width: drawWidth,
          height: drawHeight,
        });
      }
    }
    const outputBytes = await saveDocument(output);
    const blob = pdfBlob(outputBytes);
    const meta: Metric[] = [
      { label: 'Source pages', value: String(selected.length) },
      { label: 'Sheets created', value: String(Math.ceil(selected.length / perSheet)) },
      { label: 'Output size', value: formatBytes(blob.size) },
      { label: 'Original size', value: formatBytes(file.size) },
    ];
    return {
      kind: 'file', blob, name: fileBase(file.name) + '-' + perSheet + '-up.pdf', mime: 'application/pdf', preview: 'pdf',
      label: perSheet + '-up PDF', meta, note: 'Pages are scaled to fit; the source document is unchanged.',
    };
  },

  async 'pdf-interleave'(ctx) {
    if (ctx.files.length !== 2) throw new Error('Choose exactly two PDF files.');
    const first = await openDocument(new Uint8Array(await ctx.files[0].arrayBuffer()));
    const second = await openDocument(new Uint8Array(await ctx.files[1].arrayBuffer()));
    const output = await PDFDocument.create();
    const count = Math.max(first.getPageCount(), second.getPageCount());
    for (let index = 0; index < count; index += 1) {
      assertNotAborted(ctx.signal);
      if (index % 10 === 0) ctx.progress('Interleaving page ' + (index + 1) + ' of ' + count);
      if (index < first.getPageCount()) {
        const [page] = await output.copyPages(first, [index]);
        output.addPage(page);
      }
      if (index < second.getPageCount()) {
        const [page] = await output.copyPages(second, [index]);
        output.addPage(page);
      }
    }
    const bytes = await saveDocument(output);
    const blob = pdfBlob(bytes);
    return {
      kind: 'file', blob, name: fileBase(ctx.files[0].name) + '-interleaved.pdf', mime: 'application/pdf', preview: 'pdf',
      label: 'Interleaved PDF',
      meta: [
        { label: 'First document', value: first.getPageCount() + ' pages' },
        { label: 'Second document', value: second.getPageCount() + ' pages' },
        { label: 'Combined', value: output.getPageCount() + ' pages' },
        { label: 'Output size', value: formatBytes(blob.size) },
      ],
      note: 'Pages alternate A1, B1, A2, B2. Extra pages from the longer document are kept at the end.',
    };
  },
};
