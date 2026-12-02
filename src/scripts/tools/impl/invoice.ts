import type { RunContext, RunResult } from '../../../lib/tools/types';
import { escapeHtml } from '../util';

const s = (value: unknown, fallback = ''): string => (value === undefined || value === null ? fallback : String(value));
const n = (value: unknown, fallback = 0): number => {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  return Number.isFinite(parsed) ? parsed : fallback;
};

export async function createInvoice(ctx: RunContext): Promise<RunResult> {
  const business = s(ctx.values.business).trim();
  const client = s(ctx.values.client).trim();
  if (!business || !client) throw new Error('Enter your business name and the client name.');
  const currency = s(ctx.values.currency, 'USD');
  const formatter = new Intl.NumberFormat('en-US', { style: 'currency', currency });
  const items = s(ctx.values.items).split(/\r?\n/).map((line) => line.split('|').map((part) => part.trim())).filter((parts) => parts[0]);
  if (!items.length) throw new Error('Add at least one line item.');
  let subtotal = 0;
  const rows = items.map((parts) => {
    const description = parts[0] || 'Item';
    const quantity = Number(parts[1] || 1) || 1;
    const rate = Number(parts[2] || 0) || 0;
    const total = quantity * rate;
    subtotal += total;
    return { description, quantity, rate, total };
  });
  const taxRate = Math.max(0, n(ctx.values.tax, 0));
  const tax = subtotal * taxRate / 100;
  const total = subtotal + tax;
  const date = s(ctx.values.date) || new Date().toISOString().slice(0, 10);
  const number = s(ctx.values.number, 'INV-001');
  const notes = s(ctx.values.notes).trim();
  const itemRows = rows.map((row) => '<tr><td>' + escapeHtml(row.description) + '</td><td class="num">' + row.quantity + '</td><td class="num">' + formatter.format(row.rate) + '</td><td class="num">' + formatter.format(row.total) + '</td></tr>').join('');
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Invoice ${escapeHtml(number)}</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #f5f5f4; color: #171717; font: 14px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
  .sheet { width: min(820px, calc(100% - 32px)); margin: 32px auto; background: #fff; border: 1px solid #e5e5e5; padding: 48px; }
  .top { display: flex; justify-content: space-between; gap: 32px; border-bottom: 1px solid #e5e5e5; padding-bottom: 28px; }
  .brand { font-size: 20px; font-weight: 650; letter-spacing: -0.03em; }
  .label { color: #737373; font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; }
  .value { margin-top: 4px; font-weight: 550; }
  table { width: 100%; border-collapse: collapse; }
  th, td { padding: 12px 0; border-bottom: 1px solid #e5e5e5; text-align: left; }
  th { color: #737373; font-size: 11px; font-weight: 550; text-transform: uppercase; letter-spacing: 0.05em; }
  td.num, th.num { text-align: right; }
  .totals { margin-left: auto; margin-top: 22px; width: min(300px, 100%); }
  .totals div { display: flex; justify-content: space-between; padding: 6px 0; }
  .totals .grand { border-top: 1px solid #171717; margin-top: 8px; padding-top: 12px; font-size: 16px; font-weight: 650; }
  .notes { margin-top: 36px; color: #525252; white-space: pre-wrap; }
  .print { position: fixed; right: 24px; bottom: 24px; border: 0; border-radius: 8px; background: #111214; color: #fff; padding: 11px 16px; font: inherit; cursor: pointer; }
  @media print { body { background: #fff; } .sheet { width: 100%; margin: 0; border: 0; padding: 0; } .print { display: none; } }
</style>
</head>
<body>
<main class="sheet">
  <div class="top">
    <div>
      <div class="brand">${escapeHtml(business)}</div>
      <div class="label" style="margin-top:18px">Invoice ${escapeHtml(number)}</div>
      <div class="value">${escapeHtml(date)}</div>
    </div>
    <div style="text-align:right">
      <div class="label">Billed to</div>
      <div class="value">${escapeHtml(client)}</div>
    </div>
  </div>
  <table>
    <thead><tr><th>Description</th><th class="num">Qty</th><th class="num">Rate</th><th class="num">Total</th></tr></thead>
    <tbody>${itemRows}</tbody>
  </table>
  <div class="totals">
    <div><span>Subtotal</span><span>${formatter.format(subtotal)}</span></div>
    <div><span>Tax (${taxRate}%)</span><span>${formatter.format(tax)}</span></div>
    <div class="grand"><span>Total</span><span>${formatter.format(total)}</span></div>
  </div>
  ${notes ? '<div class="notes">' + escapeHtml(notes) + '</div>' : ''}
</main>
<button class="print" onclick="window.print()">Print or save as PDF</button>
</body>
</html>`;
  const blob = new Blob([html], { type: 'text/html' });
  return {
    kind: 'file', blob, name: 'invoice-' + number.replace(/[^a-zA-Z0-9._-]+/g, '-') + '.html', mime: 'text/html', preview: 'none',
    label: 'Printable invoice',
    meta: [
      { label: 'Items', value: String(rows.length) },
      { label: 'Subtotal', value: formatter.format(subtotal) },
      { label: 'Total', value: formatter.format(total) },
    ],
    note: 'Open the downloaded file and use Print or save as PDF. No invoice data is sent anywhere.',
  };
}
