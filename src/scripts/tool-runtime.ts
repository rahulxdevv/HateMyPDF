/* Spec-driven tool interface: upload, configure, run and download. */
import type { Field, RunResult, Tool } from '../lib/tools/types';
import { runnersFor } from './tools/registry';
import { copyText, formatBytes, parseTimecode } from './tools/util';
import { mountTrimmer, type Trimmer } from './tools/trimmer';
import { saveRecentOutput } from './library';

const ICON = {
  upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="h-5 w-5" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/></svg>',
  file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="h-4 w-4" aria-hidden="true"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="h-3.5 w-3.5" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>',
  up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="h-3.5 w-3.5" aria-hidden="true"><path d="m18 15-6-6-6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="h-3.5 w-3.5" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="h-4 w-4" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="h-4 w-4" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>',
  alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="h-4 w-4 shrink-0" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>',
  minus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="h-3.5 w-3.5" aria-hidden="true"><path d="M5 12h14"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="h-3.5 w-3.5" aria-hidden="true"><path d="M12 5v14"/><path d="M5 12h14"/></svg>',
};

const PRIMARY = 'gradient-button gradient-button--primary inline-flex h-11 items-center justify-center gap-2 rounded-lg px-5 text-[12.5px] font-semibold text-[#06130a] disabled:cursor-not-allowed disabled:opacity-50';
const SECONDARY = 'inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-white/[0.10] bg-transparent px-5 text-[12px] font-medium text-neutral-300 transition-colors hover:border-white/[0.18] hover:bg-white/[0.04] hover:text-white disabled:cursor-not-allowed disabled:opacity-50';

type Value = string | number | boolean;

interface State {
  tool: Tool;
  files: File[];
  result: RunResult | null;
  running: boolean;
  controller: AbortController | null;
  urls: string[];
  startedAt: number;
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function query<T extends Element>(selector: string, root: ParentNode = document): T {
  const node = root.querySelector<T>(selector);
  if (!node) throw new Error('The tool interface is missing ' + selector + '.');
  return node;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function matchesAccept(file: File, accept: string): boolean {
  const tokens = accept.split(',').map((token) => token.trim().toLowerCase()).filter(Boolean);
  if (!tokens.length || tokens.includes('*/*')) return true;
  const name = file.name.toLowerCase();
  return tokens.some((token) => {
    if (token.startsWith('.')) return name.endsWith(token);
    if (token.endsWith('/*')) return file.type.toLowerCase().startsWith(token.slice(0, -1));
    return file.type.toLowerCase() === token;
  });
}

function csvCell(value: string | number): string {
  const text = String(value);
  return /[",\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

export function initToolRuntime(): void {
  const mount = document.getElementById('tool-app');
  if (!mount) return;
  const specNode = document.getElementById('tool-spec');
  if (!specNode || !specNode.textContent) {
    mount.innerHTML = '<p class="p-6 text-sm text-neutral-400">This tool could not load its configuration.</p>';
    return;
  }
  let tool: Tool;
  try {
    tool = JSON.parse(specNode.textContent) as Tool;
  } catch {
    mount.innerHTML = '<p class="p-6 text-sm text-neutral-400">This tool configuration is not valid.</p>';
    return;
  }
  const network = new Set(['what-is-my-ip', 'internet-speed-test', 'dns-lookup', 'whois-lookup']).has(tool.slug);
  const fields = tool.fields || [];
  const multiple = Boolean(tool.file?.multiple);
  const accept = (tool.file?.accept || '').toLowerCase();
  const family = tool.kind === 'file'
    ? tool.category === 'pdf' || accept.includes('pdf') ? 'document'
      : tool.category === 'media' || /audio|video/.test(accept) ? 'media'
        : /image|png|jpeg|jpg|webp/.test(accept) ? 'image'
          : tool.category === 'dev' ? 'code' : 'file'
    : tool.kind === 'text' ? (tool.category === 'dev' ? 'code' : tool.category === 'text' ? 'writing' : 'text')
      : tool.category === 'math' ? 'calculator' : tool.category === 'daily' ? 'utility' : 'interactive';
  const split = tool.kind === 'file' && fields.length > 0 && (tool.layout === 'split' || ['image', 'document', 'media'].includes(family));
  const configTitle = tool.kind === 'file' ? 'Output settings' : tool.kind === 'text' ? 'Input and settings' : 'Settings';
  const state: State = { tool, files: [], result: null, running: false, controller: null, urls: [], startedAt: 0 };
  const sourceUrls = new WeakMap<File, string>();
  let trimmer: Trimmer | null = null;

  const uploadMarkup =
        (tool.kind === 'file' ? '<section data-upload>' +
          '<div class="flex items-baseline justify-between gap-3"><h2 class="text-[12.5px] font-semibold text-white">' + (tool.file?.label || 'Choose a file') + '</h2><span class="text-[10.5px] text-neutral-500" data-total-size></span></div>' +
          '<label for="file-uploader-input" class="tool-dropzone-glass mt-3 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-white/[0.12] bg-[#111214] px-5 ' + (split ? 'py-6' : 'py-9') + ' text-center transition-colors hover:border-[#22c55e]/45" data-dropzone>' +
            '<span class="text-[#22c55e]">' + ICON.upload + '</span>' +
            '<span class="text-[13px] font-medium text-white">Drop ' + (multiple ? 'files' : 'a file') + ' here or <span class="text-[#22c55e]">browse</span></span>' +
            '<span class="text-[11px] text-neutral-500">' + escapeHtml(tool.file?.hint || (multiple ? 'Add two or more files. Order matters.' : 'Your file stays in this tab.')) + '</span>' +
          '</label>' +
          '<input id="file-uploader-input" type="file" class="sr-only" accept="' + escapeHtml(tool.file?.accept || '') + '"' + (multiple ? ' multiple' : '') + ' />' +
          '<ul class="mt-3 space-y-2" data-file-list></ul>' +
          '<div class="mt-4" data-source-preview></div>' +
        '</section>' : '');
  const configMarkup = '<section data-config>' +
          (fields.length
            ? '<div class="mb-4 border-b border-white/[0.07] pb-3"><h2 class="text-[13px] font-semibold text-white">' + configTitle + '</h2><p class="mt-1 text-[11px] leading-5 text-neutral-500">' + (tool.kind === 'file' ? 'Fine-tune the result before you run the tool.' : tool.kind === 'text' ? 'Enter or adjust the content this tool will work with.' : 'Adjust the controls to get the result you need.') + '</p></div>' +
              '<div class="grid gap-4 ' + (split ? '' : 'sm:grid-cols-2 ') + '[&>div[data-field-wrap]]:min-w-0" data-fields></div>'
            : '<div class="hidden" data-fields></div>') +
        '</section>';
  const upload = uploadMarkup;

  const runMarkup = '<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-start">' +
    '<button type="button" class="' + SECONDARY + '" style="display:none" data-abort>Cancel</button>' +
    '<button type="button" class="' + PRIMARY + (split ? ' w-full' : ' w-full sm:w-auto') + '" data-run>' + (tool.action || 'Run tool') + '</button>' +
  '</div>';
  const statusMarkup = '<div class="hidden" data-status aria-live="polite">' +
    '<div class="tool-wait"><div class="tool-wait__chip"><span class="tool-wait__spinner" aria-hidden="true"></span><span data-status-text>Working</span></div></div>' +
  '</div>';
  const errorMarkup = '<div class="tool-control-glass hidden items-start gap-2 rounded-lg border border-white/[0.10] bg-[#181819] px-4 py-3 text-[12.5px] text-[#E5E5E5]" data-error role="alert">' + ICON.alert + '<span data-error-text></span></div>';
  const resultMarkup = '<section class="mt-10 hidden scroll-mt-20 border-t border-white/[0.07] pt-7" data-result>' +
    '<div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">' +
      '<h2 class="text-[18px] font-semibold tracking-[-0.025em] text-white" data-result-title>Result</h2>' +
      '<span class="text-[10.5px] text-neutral-500" data-duration></span>' +
    '</div>' +
    '<div class="mt-4 flex flex-wrap gap-x-8 gap-y-3" data-metrics></div>' +
    '<p class="mt-3 hidden max-w-2xl text-xs leading-relaxed text-neutral-500" data-note></p>' +
    '<div class="mt-5 flex flex-wrap gap-2" data-actions></div>' +
    '<div class="mt-4 text-left" data-preview></div>' +
  '</section>';

  mount.innerHTML =
    '<div class="tool-workspace tool-workspace--' + family + '" data-family="' + family + '">' +
      '<div class="' + (split ? 'grid items-start gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,1fr)_320px]' : 'space-y-7') + '" data-tool-layout="' + (split ? 'editor' : 'flow') + '">' +
        (split
          ? '<div class="min-w-0 space-y-5">' + upload + '</div>' +
            '<div class="space-y-6 lg:sticky lg:top-[88px]">' + configMarkup + runMarkup + statusMarkup + errorMarkup + '</div>'
          : uploadMarkup + configMarkup + runMarkup + statusMarkup + errorMarkup) +
      '</div>' +
      resultMarkup +
    '</div>';

  const uploadSection = mount.querySelector<HTMLElement>('[data-upload]');
  const fileInput = mount.querySelector<HTMLInputElement>('#file-uploader-input');
  const dropzone = mount.querySelector<HTMLElement>('[data-dropzone]');
  const fileList = mount.querySelector<HTMLElement>('[data-file-list]');
  const fieldsHost = mount.querySelector<HTMLElement>('[data-fields]');
  const totalSize = mount.querySelector<HTMLElement>('[data-total-size]');
  const runButton = query<HTMLButtonElement>('[data-run]', mount);
  const abortButton = query<HTMLButtonElement>('[data-abort]', mount);
  const statusBox = query<HTMLElement>('[data-status]', mount);
  const statusText = query<HTMLElement>('[data-status-text]', mount);
  const errorBox = query<HTMLElement>('[data-error]', mount);
  const errorText = query<HTMLElement>('[data-error-text]', mount);
  const resultBox = query<HTMLElement>('[data-result]', mount);
  const resultTitle = query<HTMLElement>('[data-result-title]', mount);
  const duration = query<HTMLElement>('[data-duration]', mount);
  const preview = query<HTMLElement>('[data-preview]', mount);
  const metrics = query<HTMLElement>('[data-metrics]', mount);
  const note = query<HTMLElement>('[data-note]', mount);
  const actions = query<HTMLElement>('[data-actions]', mount);

  function defaultValue(field: Field): Value {
    if (field.type === 'checkbox') return Boolean(field.value);
    if (field.type === 'number' || field.type === 'range' || field.type === 'slider') {
      if (field.value !== undefined) return Number(field.value);
      return field.type !== 'number' && field.min !== undefined ? field.min : '';
    }
    return field.value === undefined ? '' : String(field.value);
  }

  function isNumeric(field: Field): boolean {
    return field.type === 'number' || field.type === 'range' || field.type === 'slider';
  }

  function fieldMarkup(field: Field): string {
    const value = defaultValue(field);
    const id = 'field-' + field.id;
    const mono = field.mono ? ' font-mono' : '';
    const inputClass = 'tool-control-glass h-10 w-full rounded-lg border border-white/[0.10] bg-[#0E0F10] px-3 text-sm text-white placeholder:text-neutral-600 focus:border-[#22c55e] focus:outline-none' + mono;
    const label = '<label for="' + id + '" class="mb-1.5 block text-xs font-medium text-neutral-300">' + escapeHtml(field.label) + (field.required ? '<span class="ml-1 text-[#22c55e]">*</span>' : '') + '</label>';
    const help = field.help ? '<p class="mt-1 text-[11px] leading-relaxed text-neutral-500">' + escapeHtml(field.help) + '</p>' : '';
    const error = '<p class="mt-1 hidden text-[11px] text-[#22c55e]" data-field-error="' + field.id + '"></p>';
    let control = '';
    if (field.type === 'textarea') {
      control = '<textarea id="' + id + '" rows="' + (field.rows || 6) + '" class="tool-control-glass w-full rounded-lg border border-white/[0.10] bg-[#0E0F10] px-3 py-2.5 text-sm text-white placeholder:text-neutral-600 focus:border-[#22c55e] focus:outline-none' + mono + '" placeholder="' + escapeHtml(field.placeholder || '') + '">' + escapeHtml(String(value)) + '</textarea>';
    } else if (field.type === 'select') {
      control = '<select id="' + id + '" class="' + inputClass + '">' + (field.options || []).map((option) => '<option value="' + escapeHtml(option.value) + '"' + (String(value) === option.value ? ' selected' : '') + '>' + escapeHtml(option.label) + '</option>').join('') + '</select>';
    } else if (field.type === 'checkbox') {
      return '<div class="' + (field.half ? 'sm:col-span-1' : 'sm:col-span-2') + '" data-field-wrap="' + field.id + '">' +
        '<label class="tool-control-glass group flex cursor-pointer items-start gap-3 rounded-lg border border-white/[0.08] bg-[#0E0F10] px-3.5 py-3 transition-colors hover:border-white/[0.16]">' +
          '<input id="' + id + '" type="checkbox" class="peer sr-only"' + (value ? ' checked' : '') + ' />' +
          '<span class="mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border border-white/[0.22] bg-[#111214] text-transparent peer-checked:border-[#22c55e] peer-checked:bg-[#22c55e] peer-checked:text-[#06130a] peer-focus-visible:ring-2 peer-focus-visible:ring-[#22c55e]/30">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" class="h-3 w-3" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>' +
          '</span>' +
          '<span class="min-w-0"><span class="block text-xs font-medium leading-5 text-neutral-200">' + escapeHtml(field.label) + '</span>' +
            (field.help ? '<span class="mt-0.5 block text-[10.5px] leading-4 text-neutral-500">' + escapeHtml(field.help) + '</span>' : '') +
          '</span>' +
        '</label></div>';
    } else if (field.type === 'range') {
      control = '<div class="flex items-center gap-3"><input id="' + id + '" type="range" min="' + (field.min ?? 0) + '" max="' + (field.max ?? 100) + '" step="' + (field.step ?? 1) + '" value="' + value + '" class="tool-slider h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/[0.08] accent-[#22c55e]" />' +
        '<span class="tool-control-glass inline-flex h-8 min-w-[64px] items-center justify-center rounded-lg border border-white/[0.07] bg-[#0E0F10] px-2 text-xs font-mono text-[#22c55e]" data-range-output="' + field.id + '">' + value + (field.suffix || '') + '</span></div>';
    } else if (field.type === 'slider') {
      control = '<div data-slider-field="' + field.id + '">' +
        '<div class="mb-2 flex items-center justify-between gap-3 text-xs">' +
          '<label for="' + id + '" class="font-medium text-neutral-300">' + escapeHtml(field.label) + '</label>' +
          '<span class="font-mono text-neutral-400" data-slider-output="' + field.id + '"></span>' +
        '</div>' +
        '<input id="' + id + '" type="range" min="' + (field.min ?? 0) + '" max="' + (field.max ?? 100) + '" step="' + (field.step ?? 1) + '" value="' + value + '" class="tool-slider h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/[0.08] accent-[#22c55e]" />' +
      '</div>';
      return '<div class="' + (field.half ? 'sm:col-span-1' : 'sm:col-span-2') + '" data-field-wrap="' + field.id + '"' + (field.when ? ' data-when-field="' + field.when.field + '" data-when-equals="' + escapeHtml(String(field.when.equals)) + '"' : '') + '>' +
        control + help + error + '</div>';
    } else if (field.type === 'segmented') {
      const options = field.options || [];
      control = '<div class="tool-control-glass flex w-full gap-0.5 rounded-lg border border-white/[0.10] bg-[#0E0F10] p-1" role="group" aria-label="' + escapeHtml(field.label) + '" data-segmented="' + field.id + '">' +
        options.map((option) =>
          '<button type="button" data-segment="' + escapeHtml(option.value) + '" aria-pressed="' + (String(value) === option.value ? 'true' : 'false') + '" class="flex-1 cursor-pointer whitespace-nowrap rounded-md px-2 py-1.5 text-[11.5px] font-medium leading-5 text-neutral-400 transition-colors hover:text-white [&[aria-pressed=true]]:bg-white/[0.07] [&[aria-pressed=true]]:text-white">' +
            escapeHtml(option.label) +
          '</button>').join('') +
        '</div>' +
        '<input type="hidden" id="' + id + '" value="' + escapeHtml(String(value)) + '" />';
    } else if (field.type === 'color') {
      control = '<div class="flex items-center gap-2"><input id="' + id + '" type="color" value="' + escapeHtml(String(value || '#000000')) + '" class="tool-control-glass h-10 w-12 cursor-pointer rounded-lg border border-white/[0.10] bg-[#0E0F10] p-1" />' +
        '<span class="text-xs font-mono text-neutral-400" data-color-output="' + field.id + '">' + escapeHtml(String(value)) + '</span></div>';
    } else {
      const type = field.type === 'date' ? 'date' : field.type === 'password' ? 'password' : field.type === 'number' ? 'number' : 'text';
      control = '<input id="' + id + '" type="' + type + '" value="' + escapeHtml(String(value)) + '"' +
        (field.type === 'number' ? ' min="' + (field.min ?? '') + '" max="' + (field.max ?? '') + '" step="' + (field.step ?? 'any') + '"' : '') +
        ' placeholder="' + escapeHtml(field.placeholder || '') + '" class="' + inputClass + '"' + (field.suffix ? ' style="padding-right:3.25rem"' : '') + ' />' +
        (field.suffix ? '<span class="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-mono text-neutral-500">' + escapeHtml(field.suffix) + '</span>' : '');
    }
    if (field.type === 'number') {
      const step = field.step && field.step >= 1 ? field.step : 1;
      control = '<div class="flex items-stretch gap-2">' +
        '<div class="relative flex-1">' + control + '</div>' +
        '<div class="tool-control-glass flex items-stretch overflow-hidden rounded-lg border border-white/[0.10] bg-[#0E0F10]">' +
          '<button type="button" data-step="-1" class="flex w-9 cursor-pointer items-center justify-center text-neutral-400 transition-colors hover:bg-white/[0.05] hover:text-white" aria-label="Decrease ' + escapeHtml(field.label) + '">' + ICON.minus + '</button>' +
          '<span class="w-px bg-white/[0.08]"></span>' +
          '<button type="button" data-step="1" class="flex w-9 cursor-pointer items-center justify-center text-neutral-400 transition-colors hover:bg-white/[0.05] hover:text-white" aria-label="Increase ' + escapeHtml(field.label) + '">' + ICON.plus + '</button>' +
        '</div>' +
      '</div>';
    }
    if (field.suffix && field.type !== 'range' && field.type !== 'number') control = '<div class="relative">' + control + '</div>';
    const heading = field.type === 'segmented' ? '<p class="mb-1.5 text-xs font-medium text-neutral-300">' + escapeHtml(field.label) + '</p>' : label;
    return '<div class="' + (field.half ? 'sm:col-span-1' : 'sm:col-span-2') + '" data-field-wrap="' + field.id + '"' + (field.when ? ' data-when-field="' + field.when.field + '" data-when-equals="' + escapeHtml(String(field.when.equals)) + '"' : '') + '>' +
      heading + control + help + error + '</div>';
  }

  function sliderText(field: Field, raw: string): string {
    if (field.display === 'percent') return raw + '%';
    return raw + (field.suffix || '');
  }

 function paintSlider(input: HTMLInputElement): void {
 const min = Number(input.min || 0);
 const max = Number(input.max || 100);
 const value = Number(input.value || 0);
 const span = max - min;
 const percent = span > 0 ? ((value - min) / span) * 100 : 0;
 input.style.setProperty('--fill', Math.min(100, Math.max(0, percent)) + '%');
 }

 function syncSliderOutputs(): void {
 for (const field of fields) {
 if (field.type !== 'slider' && field.type !== 'range') continue;
 const input = fieldsHost.querySelector<HTMLInputElement>('#field-' + field.id);
 if (input) paintSlider(input);
 if (field.type !== 'slider') continue;
 const output = fieldsHost.querySelector<HTMLElement>('[data-slider-output="' + field.id + '"]');
 if (input && output) output.textContent = sliderText(field, input.value);
 }
 }

  fieldsHost.innerHTML = fields.map(fieldMarkup).join('');

  function values(): Record<string, Value> {
    const output: Record<string, Value> = {};
    for (const field of fields) {
      const wrap = fieldsHost.querySelector<HTMLElement>('[data-field-wrap="' + field.id + '"]');
      if (wrap && wrap.hidden) continue;
      const input = fieldsHost.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('#field-' + field.id);
      if (!input) continue;
      if (field.type === 'checkbox') output[field.id] = (input as HTMLInputElement).checked;
      else if (isNumeric(field)) output[field.id] = input.value === '' ? '' : Number(input.value);
      else output[field.id] = input.value;
    }
    return output;
  }

  function syncConditional(): void {
    const current = values();
    for (const field of fields) {
      if (!field.when) continue;
      const wrap = fieldsHost.querySelector<HTMLElement>('[data-field-wrap="' + field.id + '"]');
      if (!wrap) continue;
      const active = String(current[field.when.field]) === String(field.when.equals);
      wrap.hidden = !active;
      if (!active) {
        const error = wrap.querySelector<HTMLElement>('[data-field-error]');
        if (error) error.hidden = true;
      }
    }
    const countLabel = mount.querySelector<HTMLElement>('[data-option-count]');
    if (countLabel) {
      const visible = fields.filter((field) => {
        const wrap = fieldsHost.querySelector<HTMLElement>('[data-field-wrap="' + field.id + '"]');
        return !wrap || !wrap.hidden;
      }).length;
      countLabel.textContent = visible + (visible === 1 ? ' option' : ' options');
    }
  }

  function renderFiles(): void {
    if (!fileList) return;
    fileList.innerHTML = state.files.map((file, index) => {
      const isImage = /^image\//i.test(file.type) || /\.(png|jpe?g|webp|gif|avif|bmp|svg|heic)$/i.test(file.name);
      const fileMark = isImage ? '<img src="' + sourceUrl(file) + '" alt="" class="h-9 w-9 shrink-0 rounded-md border border-white/[0.08] bg-[#0E0F10] object-cover" />' : '<span class="text-[#22c55e]">' + ICON.file + '</span>';
      return '<li data-file-row data-file-index="' + index + '" draggable="' + (multiple ? 'true' : 'false') + '" class="tool-box-glass group flex items-center gap-3 rounded-lg border border-white/[0.07] bg-[#111214] px-3 py-2.5 transition-colors hover:border-white/[0.12]">' +
        (multiple ? '<span data-drag-handle class="hidden cursor-grab touch-none text-neutral-600 transition-colors group-hover:text-neutral-400 sm:block" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor" class="h-4 w-4"><circle cx="9" cy="5" r="1.3"/><circle cx="15" cy="5" r="1.3"/><circle cx="9" cy="12" r="1.3"/><circle cx="15" cy="12" r="1.3"/><circle cx="9" cy="19" r="1.3"/><circle cx="15" cy="19" r="1.3"/></svg></span>' : '') +
        fileMark +
        '<div class="min-w-0 flex-1"><p class="truncate text-xs font-medium text-white">' + escapeHtml(file.name) + '</p><p class="text-[11px] font-mono text-neutral-500">' + formatBytes(file.size) + '</p></div>' +
        (multiple ? '<div class="flex items-center gap-1 sm:hidden">' +
          '<button type="button" class="rounded-md border border-white/[0.08] p-1.5 text-neutral-400 hover:text-white disabled:opacity-30" data-move="' + index + '" data-direction="-1" aria-label="Move ' + escapeHtml(file.name) + ' up"' + (index === 0 ? ' disabled' : '') + '>' + ICON.up + '</button>' +
          '<button type="button" class="rounded-md border border-white/[0.08] p-1.5 text-neutral-400 hover:text-white disabled:opacity-30" data-move="' + index + '" data-direction="1" aria-label="Move ' + escapeHtml(file.name) + ' down"' + (index === state.files.length - 1 ? ' disabled' : '') + '>' + ICON.down + '</button>' +
        '</div>' : '') +
        '<button type="button" class="rounded border border-[#2a2b2e] p-1.5 text-neutral-400 hover:text-white" data-remove="' + index + '" aria-label="Remove ' + escapeHtml(file.name) + '">' + ICON.close + '</button>' +
      '</li>';
    }).join('');
    uploadSection?.classList.toggle('has-files', state.files.length > 0);
    if (totalSize) totalSize.textContent = state.files.length ? state.files.length + (state.files.length === 1 ? ' file' : ' files') + ' / ' + formatBytes(state.files.reduce((sum, file) => sum + file.size, 0)) : '';
  }

  function addFiles(incoming: File[]): void {
    clearError();
    const spec = tool.file;
    if (!spec) return;
    const accepted: File[] = [];
    for (const file of incoming) {
      if (!matchesAccept(file, spec.accept)) {
        showError('"' + file.name + '" is not the right file type. Accepted: ' + spec.accept.replace(/,/g, ', ') + '.');
        continue;
      }
      if (file.size === 0) {
        showError('"' + file.name + '" is empty.');
        continue;
      }
      accepted.push(file);
    }
    if (!accepted.length) return;
    if (multiple) {
      state.files = [...state.files, ...accepted];
    } else {
      for (const old of state.files) {
        const url = sourceUrls.get(old);
        if (url && old !== accepted[0]) URL.revokeObjectURL(url);
        sourceUrls.delete(old);
      }
      state.files = [accepted[0]];
    }
    renderFiles();
    sourcePreview();
    hideResult();
  }

  function showError(message: string): void {
    errorText.textContent = message;
    errorBox.classList.remove('hidden');
    errorBox.classList.add('flex');
  }

  function clearError(): void {
    errorText.textContent = '';
    errorBox.classList.add('hidden');
    errorBox.classList.remove('flex');
    fieldsHost.querySelectorAll<HTMLElement>('[data-field-error]').forEach((node) => {
      node.hidden = true;
      node.textContent = '';
    });
    fieldsHost.querySelectorAll<HTMLElement>('[aria-invalid]').forEach((node) => node.removeAttribute('aria-invalid'));
  }

  function setStatus(message: string): void {
    statusText.textContent = message || 'Working';
    statusBox.classList.remove('hidden');
  }

  function setRunning(running: boolean): void {
    state.running = running;
    runButton.disabled = running;
    abortButton.style.display = running ? 'inline-flex' : 'none';
    if (!running) statusBox.classList.add('hidden');
  }

  function validate(): { message: string; focus?: HTMLElement } | null {
    if (tool.kind === 'file') {
      const minimum = tool.file?.minFiles || 1;
      if (state.files.length < minimum) return { message: minimum > 1 ? 'Add at least ' + minimum + ' files.' : 'Choose a file first.', focus: dropzone || undefined };
    }
    for (const field of fields) {
      const wrap = fieldsHost.querySelector<HTMLElement>('[data-field-wrap="' + field.id + '"]');
      if (wrap && wrap.hidden) continue;
      const input = fieldsHost.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('#field-' + field.id);
      const error = fieldsHost.querySelector<HTMLElement>('[data-field-error="' + field.id + '"]');
      if (!input) continue;
      if (field.required) {
        const empty = field.type === 'checkbox' ? !(input as HTMLInputElement).checked : !input.value.trim();
        if (empty) {
          if (error) {
            error.textContent = 'This field is required.';
            error.hidden = false;
          }
          input.setAttribute('aria-invalid', 'true');
          return { message: 'Fill in ' + field.label.toLowerCase() + ' to continue.', focus: input };
        }
      }
      if (field.type === 'number' && input.value.trim()) {
        const value = Number(input.value);
        if (!Number.isFinite(value)) {
          if (error) {
            error.textContent = 'Enter a valid number.';
            error.hidden = false;
          }
          return { message: field.label + ' must be a number.', focus: input };
        }
        if ((field.min !== undefined && value < field.min) || (field.max !== undefined && value > field.max)) {
          if (error) {
            error.textContent = 'Use a value between ' + field.min + ' and ' + field.max + '.';
            error.hidden = false;
          }
          input.setAttribute('aria-invalid', 'true');
          return { message: field.label + ' is outside the allowed range.', focus: input };
        }
      }
    }
    return null;
  }

  function revokeUrls(): void {
    for (const url of state.urls) URL.revokeObjectURL(url);
    state.urls = [];
  }

  function objectUrl(blob: Blob): string {
    const url = URL.createObjectURL(blob);
    state.urls.push(url);
    return url;
  }

  function actionLink(label: string, url: string, name: string, primary = true): HTMLAnchorElement {
    const link = element('a', primary ? PRIMARY : SECONDARY);
    link.href = url;
    link.download = name;
    const icon = element('span', 'contents');
    icon.innerHTML = ICON.download;
    link.append(icon, element('span', '', label));
    return link;
  }

  async function rememberResult(result: RunResult): Promise<void> {
    if (tool.kind !== 'file') return;
    if (result.kind === 'file') {
      recordOutput(result.blob, result.name);
      return;
    }
    if (result.kind !== 'files' || !result.items.length) return;
    try {
      const { zipStore } = await import('./tools/zip');
      const blob = await zipStore(result.items.map((item) => ({ name: item.name, data: item.blob })));
      recordOutput(blob, result.zipName || 'hatemypdf-files.zip');
    } catch {
      // A recent copy is a convenience; the live download still works if storage cannot be prepared.
    }
  }

  function actionButton(label: string, icon: string, onClick: () => void | Promise<void>): HTMLButtonElement {
    const button = element('button', SECONDARY);
    button.type = 'button';
    button.innerHTML = icon + '<span>' + escapeHtml(label) + '</span>';
    button.addEventListener('click', () => void onClick());
    return button;
  }

  function renderMetrics(items: RunResult['meta']): void {
    metrics.innerHTML = '';
    if (!items || !items.length) {
      metrics.classList.add('hidden');
      return;
    }
    metrics.classList.remove('hidden');
    for (const item of items) {
      const card = element('div', 'min-w-[120px]');
      card.appendChild(element('p', 'text-[10.5px] font-medium text-neutral-500', item.label));
      const value = element('p', 'mt-1 text-[13px] font-medium text-white');
      if (item.before !== undefined && item.after !== undefined) {
        value.textContent = item.before + ' to ' + item.after;
      } else {
        value.textContent = item.value || '';
      }
      card.appendChild(value);
      if (item.hint) card.appendChild(element('p', 'mt-0.5 text-[10px] text-neutral-500', item.hint));
      metrics.appendChild(card);
    }
  }

  function syncTrimFields(start: number, end: number): void {
    const startInput = fieldsHost.querySelector<HTMLInputElement>('#field-start');
    const endInput = fieldsHost.querySelector<HTMLInputElement>('#field-end');
    if (startInput) startInput.value = String(start);
    if (endInput) endInput.value = String(end);
  }

  function sourcePreview(): void {
    const host = mount.querySelector<HTMLElement>('[data-source-preview]');
    if (!host) return;
    trimmer?.destroy();
    trimmer = null;
    host.innerHTML = '';
    const file = state.files[0];
    if (!file) return;
    const isAudio = /^audio\//.test(file.type || '') || /\.(mp3|wav|ogg|m4a|aac|flac|opus)$/i.test(file.name);
    const isVideo = /^video\//.test(file.type || '') || /\.(mp4|webm|mov|mkv|m4v)$/i.test(file.name);
    const isImage = /^image\//.test(file.type || '') || /\.(png|jpe?g|webp|gif|avif|bmp|svg|heic)$/i.test(file.name);
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    if (tool.slug === 'audio-trimmer' && isAudio) {
      const stage = element('div', 'tool-box-glass overflow-hidden rounded-xl border border-white/[0.07] bg-[#111214] p-3');
      host.appendChild(stage);
      mountTrimmer(stage, file, {
        start: parseTimecode(fieldsHost.querySelector<HTMLInputElement>('#field-start')?.value || '0'),
        end: 0,
        onChange: syncTrimFields,
      }).then((instance) => {
        trimmer = instance;
      }).catch(() => {
        stage.innerHTML = '';
        stage.appendChild(element('p', 'p-4 text-xs text-neutral-400', 'This browser could not read the audio file. Try an MP3, WAV or M4A file.'));
      });
      return;
    }
    const mode = tool.sourcePreview || (isImage ? 'image' : isPdf ? 'pdf' : undefined);
    if (!mode && !isAudio && !isVideo) return;
    if (isAudio || isVideo) {
      const card = element('div', 'tool-box-glass overflow-hidden rounded-xl border border-white/[0.07] bg-[#111214] p-4');
      const media = element(isVideo ? 'video' : 'audio', isVideo ? 'max-h-[320px] w-full rounded-lg bg-black' : 'w-full');
      media.src = sourceUrl(file);
      media.controls = true;
      media.preload = 'metadata';
      card.appendChild(media);
      host.appendChild(card);
      return;
    }
    if (!mode) return;
    if (mode === 'image' && !isImage) return;
    if (mode === 'pdf' && !isPdf) return;
    const card = element('div', 'tool-box-glass overflow-hidden rounded-xl border border-white/[0.07] bg-[#111214]');
    card.appendChild(element('p', 'border-b border-white/[0.07] px-3 py-2 text-[10.5px] font-medium text-neutral-500', 'Source'));
    if (mode === 'image') {
      const image = element('img', 'mx-auto max-h-[260px] w-full bg-[#0E0F10] object-contain p-2');
      image.src = sourceUrl(file);
      image.alt = file.name;
      card.appendChild(image);
    } else {
      const frame = element('iframe', 'h-[320px] w-full bg-white');
      frame.src = sourceUrl(file);
      frame.title = file.name;
      card.appendChild(frame);
    }
    host.appendChild(card);
  }

  function sourceUrl(file: File): string {
    const existing = sourceUrls.get(file);
    if (existing) return existing;
    const url = URL.createObjectURL(file);
    sourceUrls.set(file, url);
    return url;
  }

  function comparePair(result: RunResult): void {
    const mode = tool.compare;
    if (!mode || result.kind !== 'file' || !state.files.length) return;
    const resultUrl = objectUrl(result.blob);
    let sourceNode: HTMLElement;
    if (mode === 'image') {
      const image = element('img', 'mx-auto max-h-[320px] w-full bg-[#0E0F10] object-contain p-2');
      image.src = sourceUrl(state.files[0]);
      image.alt = 'Original ' + state.files[0].name;
      sourceNode = image;
    } else {
      const frame = element('iframe', 'h-[360px] w-full bg-white');
      frame.src = sourceUrl(state.files[0]);
      frame.title = 'Original ' + state.files[0].name;
      sourceNode = frame;
    }
    const grid = element('div', 'grid gap-3 sm:grid-cols-2');
    const before = element('div', 'tool-box-glass overflow-hidden rounded-xl border border-white/[0.07] bg-[#111214]');
    before.appendChild(element('p', 'flex items-center justify-between gap-2 border-b border-white/[0.07] px-3 py-2 text-[10.5px] text-neutral-500', 'Original'));
    before.firstElementChild?.appendChild(element('span', 'font-mono', formatBytes(state.files[0].size)));
    before.appendChild(sourceNode);
    const after = element('div', 'tool-box-glass overflow-hidden rounded-xl border border-white/[0.07] bg-[#111214]');
    after.appendChild(element('p', 'flex items-center justify-between gap-2 border-b border-white/[0.07] px-3 py-2 text-[10.5px] text-neutral-500', 'Result'));
    after.firstElementChild?.appendChild(element('span', 'font-mono', formatBytes(result.blob.size)));
    if (mode === 'image') {
      const image = element('img', 'tool-reveal mx-auto max-h-[320px] w-full bg-[#0E0F10] object-contain p-2');
      image.src = resultUrl;
      image.alt = 'Result ' + result.name;
      after.appendChild(image);
    } else {
      const frame = element('iframe', 'h-[360px] w-full bg-white');
      frame.src = resultUrl;
      frame.title = 'Result ' + result.name;
      after.appendChild(frame);
    }
    grid.appendChild(before);
    grid.appendChild(after);
    preview.appendChild(grid);
  }

  function renderResult(result: RunResult, elapsed: number): void {
    revokeUrls();
    resultBox.classList.remove('hidden');
    preview.innerHTML = '';
    actions.innerHTML = '';
    resultTitle.textContent = result.label || (tool.kind === 'file' ? 'Your file is ready' : 'Result');
    duration.textContent = elapsed < 1000 ? Math.round(elapsed) + ' ms' : (elapsed / 1000).toFixed(1) + ' s';
    renderMetrics(result.meta);
    note.textContent = result.note || '';
    note.classList.toggle('hidden', !result.note);

    if (result.kind === 'text') {
      const block = element('pre', 'tool-box-glass max-h-[560px] overflow-auto rounded-xl border border-white/[0.07] bg-[#0E0F10] p-4 text-xs leading-relaxed text-[#E5E5E5] ' + (family === 'code' ? 'font-mono' : 'whitespace-pre-wrap'));
      block.textContent = result.text;
      preview.appendChild(block);
      actions.appendChild(actionButton('Copy', ICON.copy, async () => {
        await copyText(result.text);
      }));
      const blob = new Blob([result.text], { type: result.mime || 'text/plain' });
      actions.appendChild(actionLink('Download', objectUrl(blob), result.downloadName || 'hatemypdf-result.txt'));
    } else if (result.kind === 'html') {
      const frame = element('iframe', 'h-[420px] w-full rounded-xl border sm:h-[480px] border-white/[0.07] bg-white');
      frame.setAttribute('sandbox', '');
      frame.setAttribute('title', result.label || 'Result preview');
      frame.srcdoc = result.html;
      preview.appendChild(frame);
      const html = result.text || result.html;
      actions.appendChild(actionButton('Copy HTML', ICON.copy, async () => {
        await copyText(html);
      }));
      actions.appendChild(actionLink('Download HTML', objectUrl(new Blob([html], { type: 'text/html' })), result.downloadName || 'hatemypdf-result.html'));
    } else if (result.kind === 'table') {
      const wrapper = element('div', 'tool-box-glass max-h-[460px] overflow-auto rounded-xl border border-white/[0.07]');
      const table = element('table', 'min-w-full text-left text-xs');
      const head = element('thead', 'sticky top-0 bg-[#0E0F10]');
      const headRow = element('tr');
      for (const column of result.columns) headRow.appendChild(element('th', 'whitespace-nowrap border-b border-white/[0.08] px-3 py-2 font-mono text-[10px] text-neutral-400', column));
      head.appendChild(headRow);
      table.appendChild(head);
      const body = element('tbody');
      for (const row of result.rows) {
        const tr = element('tr', 'border-b border-[#1f2022] last:border-0');
        row.forEach((cell, index) => tr.appendChild(element('td', 'whitespace-pre-wrap px-3 py-2 align-top ' + (index === 0 ? 'text-neutral-300' : 'text-white'), String(cell))));
        body.appendChild(tr);
      }
      table.appendChild(body);
      wrapper.appendChild(table);
      preview.appendChild(wrapper);
      const csv = [result.columns.map(csvCell).join(','), ...result.rows.map((row) => row.map(csvCell).join(','))].join('\n');
      actions.appendChild(actionButton('Copy CSV', ICON.copy, async () => {
        await copyText(csv);
      }));
      actions.appendChild(actionLink('Download CSV', objectUrl(new Blob([csv], { type: 'text/csv' })), result.downloadName || 'hatemypdf-results.csv'));
    } else if (result.kind === 'file') {
      const type = result.mime || result.blob.type;
      const kind = result.preview || (type.startsWith('image/') ? 'image' : type === 'application/pdf' ? 'pdf' : type.startsWith('audio/') ? 'audio' : type.startsWith('video/') ? 'video' : 'none');
      const url = objectUrl(result.blob);
      const compared = Boolean(tool.compare);
      if (kind === 'image' && !compared) {
        const image = element('img', 'tool-reveal mx-auto max-h-[420px] w-auto max-w-full rounded-xl border border-white/[0.07] bg-[#0E0F10] object-contain');
        image.src = url;
        image.alt = result.label || 'Result preview';
        preview.appendChild(image);
      } else if (kind === 'pdf' && !compared) {
        const frame = element('iframe', 'h-[420px] w-full rounded-xl border sm:h-[480px] border-white/[0.07] bg-white');
        frame.src = url;
        frame.title = result.label || 'PDF preview';
        preview.appendChild(frame);
      } else if (kind === 'audio') {
        const audio = element('audio', 'w-full');
        audio.controls = true;
        audio.src = url;
        preview.appendChild(audio);
      } else if (kind === 'video') {
        const video = element('video', 'mx-auto max-h-[420px] w-full rounded-xl border border-white/[0.07] bg-black');
        video.controls = true;
        video.src = url;
        preview.appendChild(video);
      } else if (kind === 'none') {
        const card = element('div', 'tool-box-glass flex items-center gap-3 rounded-xl border border-white/[0.07] bg-[#0E0F10] px-4 py-3');
        const icon = element('span', 'text-[#22c55e]');
        icon.innerHTML = ICON.file;
        card.appendChild(icon);
        const info = element('div', 'min-w-0');
        info.appendChild(element('p', 'truncate text-sm text-white', result.name));
        info.appendChild(element('p', 'text-[11px] font-mono text-neutral-500', formatBytes(result.blob.size)));
        card.appendChild(info);
        preview.appendChild(card);
      }
      actions.appendChild(actionLink('Download ' + result.name, url, result.name));
      if (tool.compare) comparePair(result);
    } else {
      const list = element('ul', 'space-y-2');
      for (const item of result.items) {
        const row = element('li', 'tool-box-glass flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#0E0F10] px-4 py-3');
        const info = element('div', 'min-w-0');
        info.appendChild(element('p', 'truncate text-xs font-medium text-white', item.name));
        info.appendChild(element('p', 'text-[11px] font-mono text-neutral-500', formatBytes(item.blob.size)));
        row.appendChild(info);
        row.appendChild(actionLink('Download', objectUrl(item.blob), item.name, false));
        list.appendChild(row);
      }
      preview.appendChild(list);
      actions.appendChild(actionButton('Download all as ZIP', ICON.download, async () => {
        const { zipStore } = await import('./tools/zip');
        const blob = await zipStore(result.items.map((item) => ({ name: item.name, data: item.blob })));
        const url = objectUrl(blob);
        const link = actionLink('Download ZIP', url, result.zipName || 'hatemypdf-files.zip');
        link.click();
      }));
    }
    void rememberResult(result);
    resultBox.scrollIntoView({ block: 'nearest' });
  }

  function hideResult(): void {
    state.result = null;
    resultBox.classList.add('hidden');
    preview.innerHTML = '';
    actions.innerHTML = '';
    revokeUrls();
  }

  async function run(): Promise<void> {
    if (state.running) return;
    clearError();
    hideResult();
    const problem = validate();
    if (problem) {
      showError(problem.message);
      if (problem.focus) problem.focus.focus();
      return;
    }
    const controller = new AbortController();
    state.controller = controller;
    state.startedAt = performance.now();
    setRunning(true);
    setStatus('Preparing');
    try {
      const runners = await runnersFor(tool.category);
      const runner = runners[tool.slug] || (typeof (tool as { runner?: string }).runner === 'string' ? runners[(tool as { runner?: string }).runner as string] : undefined);
      if (!runner) throw new Error('This tool is not available yet.');
      const result = await runner({
        files: state.files,
        values: values(),
        progress: (message) => setStatus(message),
        signal: controller.signal,
      });
      if (controller.signal.aborted) throw new DOMException('Cancelled', 'AbortError');
      state.result = result;
      renderResult(result, performance.now() - state.startedAt);
    } catch (error) {
      const name = error instanceof DOMException ? error.name : (error as Error).name;
      if (name === 'AbortError') {
        showError('Cancelled. Nothing was downloaded.');
      } else {
        const message = error instanceof Error ? error.message : String(error);
        showError(message || 'The tool could not finish. Try different settings.');
      }
    } finally {
      state.controller = null;
      setRunning(false);
    }
  }

  function reset(): void {
    if (state.running) state.controller?.abort();
    revokeUrls();
    const previousFiles = state.files;
    state.files = [];
    state.result = null;
    if (fileInput) fileInput.value = '';
    for (const file of previousFiles) {
      const url = sourceUrls.get(file);
      if (url) URL.revokeObjectURL(url);
      sourceUrls.delete(file);
    }
    renderFiles();
    sourcePreview();
    for (const field of fields) {
      const input = fieldsHost.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('#field-' + field.id);
      if (!input) continue;
      const value = defaultValue(field);
      if (field.type === 'checkbox') (input as HTMLInputElement).checked = Boolean(value);
      else input.value = String(value);
      if (field.type === 'range') {
        const output = fieldsHost.querySelector<HTMLElement>('[data-range-output="' + field.id + '"]');
        if (output) output.textContent = String(value) + (field.suffix || '');
      }
      if (field.type === 'segmented') {
        fieldsHost.querySelectorAll<HTMLElement>('[data-segmented="' + field.id + '"] [data-segment]').forEach((button) => {
          button.setAttribute('aria-pressed', button.dataset.segment === String(value) ? 'true' : 'false');
        });
      }
      if (field.type === 'color') {
        const output = fieldsHost.querySelector<HTMLElement>('[data-color-output="' + field.id + '"]');
        if (output) output.textContent = String(value);
      }
    }
    clearError();
    hideResult();
    syncConditional();
    syncSliderOutputs();
  }

  fieldsHost.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    const stepButton = target.closest<HTMLElement>('[data-step]');
    if (stepButton) {
      const wrap = stepButton.closest<HTMLElement>('[data-field-wrap]');
      const input = wrap?.querySelector<HTMLInputElement>('input[type="number"]');
      if (input) {
        const field = fields.find((item) => item.id === input.id.replace('field-', ''));
        const step = field?.step && field.step >= 1 ? field.step : 1;
        const direction = Number(stepButton.dataset.step) || 1;
        const min = field?.min ?? -Infinity;
        const max = field?.max ?? Infinity;
        const next = Math.min(max, Math.max(min, (Number(input.value) || 0) + step * direction));
        input.value = String(next);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.focus();
      }
      return;
    }
    const segment = target.closest<HTMLElement>('[data-segment]');
    if (segment) {
      const group = segment.closest<HTMLElement>('[data-segmented]');
      if (!group) return;
      const value = segment.dataset.segment || '';
      const hidden = group.parentElement?.querySelector<HTMLInputElement>('input[type="hidden"]') || group.querySelector<HTMLInputElement>('input[type="hidden"]');
      if (hidden) {
        hidden.value = value;
        hidden.dispatchEvent(new Event('change', { bubbles: true }));
      }
      group.querySelectorAll<HTMLElement>('[data-segment]').forEach((button) => {
        button.setAttribute('aria-pressed', button === segment ? 'true' : 'false');
      });
      syncConditional();
    }
  });

  fieldsHost.addEventListener('keydown', (event) => {
    if (family !== 'code' || event.key !== 'Tab') return;
    const target = event.target as HTMLTextAreaElement;
    if (target.tagName !== 'TEXTAREA') return;
    event.preventDefault();
    const start = target.selectionStart;
    const end = target.selectionEnd;
    const current = target.value;
    if (event.shiftKey) {
      const lineStart = current.lastIndexOf('\\n', Math.max(0, start - 1)) + 1;
      if (current.slice(lineStart, lineStart + 2) === '  ') {
        target.value = current.slice(0, lineStart) + current.slice(lineStart + 2);
        const next = Math.max(lineStart, start - 2);
        target.setSelectionRange(next, Math.max(next, end - 2));
      } else target.setSelectionRange(start, end);
    } else {
      target.value = current.slice(0, start) + '  ' + current.slice(end);
      target.setSelectionRange(start + 2, start + 2);
    }
    target.dispatchEvent(new Event('input', { bubbles: true }));
  });
  fieldsHost.addEventListener('input', (event) => {
    const target = event.target as HTMLInputElement;
    if (target.type === 'range') {
 paintSlider(target);
      const output = fieldsHost.querySelector<HTMLElement>('[data-range-output="' + target.id.replace('field-', '') + '"]');
      const field = fields.find((item) => item.id === target.id.replace('field-', ''));
      if (output) output.textContent = target.value + (field?.suffix || '');
    }
    if (target.type === 'color') {
      const output = fieldsHost.querySelector<HTMLElement>('[data-color-output="' + target.id.replace('field-', '') + '"]');
      if (output) output.textContent = target.value;
    }
    if (target.type === 'range' && target.closest('[data-slider-field]')) {
      const field = fields.find((item) => item.id === target.id.replace('field-', ''));
      const output = fieldsHost.querySelector<HTMLElement>('[data-slider-output="' + target.id.replace('field-', '') + '"]');
      if (field && output) output.textContent = sliderText(field, target.value);
    }
    syncConditional();
  });
  fieldsHost.addEventListener('change', syncConditional);

  // Files produced by a file tool stay in this browser so a closed tab does not force another upload.
  function recordOutput(blob: Blob, fileName: string): void {
    if (tool.kind !== 'file' || blob.size > 64 * 1024 * 1024) return;
    void saveRecentOutput({
      slug: tool.slug,
      toolName: tool.name,
      fileName,
      mime: blob.type || 'application/octet-stream',
      size: blob.size,
      createdAt: Date.now(),
      blob,
    });
  }

  runButton.addEventListener('click', () => void run());
  abortButton.addEventListener('click', () => {
    abortButton.disabled = true;
    state.controller?.abort();
    window.setTimeout(() => { abortButton.disabled = false; }, 400);
  });

  if (fileInput) {
    fileInput.addEventListener('change', () => {
      const chosen = Array.from(fileInput.files || []);
      fileInput.value = '';
      if (chosen.length) addFiles(chosen);
    });
  }
  if (dropzone) {
    ['dragenter', 'dragover'].forEach((name) => dropzone.addEventListener(name, (event) => {
      event.preventDefault();
      dropzone.classList.add('border-[#22c55e]', 'bg-[#141516]');
    }));
    ['dragleave', 'drop'].forEach((name) => dropzone.addEventListener(name, (event) => {
      event.preventDefault();
      dropzone.classList.remove('border-[#22c55e]', 'bg-[#141516]');
    }));
    dropzone.addEventListener('drop', (event) => {
      const dropped = Array.from((event as DragEvent).dataTransfer?.files || []);
      if (dropped.length) addFiles(dropped);
    });
  }
  if (fileList) {
    let draggedIndex: number | null = null;
    fileList.addEventListener('dragstart', (event) => {
      const row = (event.target as HTMLElement).closest<HTMLElement>('[data-file-row]');
      if (!row || !multiple) return;
      draggedIndex = Number(row.dataset.fileIndex);
      row.classList.add('opacity-40');
      (event as DragEvent).dataTransfer?.setData('text/plain', String(draggedIndex));
      if ((event as DragEvent).dataTransfer) (event as DragEvent).dataTransfer!.effectAllowed = 'move';
    });
    fileList.addEventListener('dragover', (event) => {
      const dragEvent = event as DragEvent;
      const row = (event.target as HTMLElement).closest<HTMLElement>('[data-file-row]');
      if (!row || draggedIndex === null) return;
      dragEvent.preventDefault();
      dragEvent.dataTransfer!.dropEffect = 'move';
    });
    fileList.addEventListener('drop', (event) => {
      const row = (event.target as HTMLElement).closest<HTMLElement>('[data-file-row]');
      if (!row || draggedIndex === null) return;
      event.preventDefault();
      const targetIndex = Number(row.dataset.fileIndex);
      const [moved] = state.files.splice(draggedIndex, 1);
      state.files.splice(targetIndex, 0, moved);
      draggedIndex = null;
      renderFiles();
      sourcePreview();
      hideResult();
    });
    fileList.addEventListener('dragend', () => {
      draggedIndex = null;
      fileList.querySelectorAll('[data-file-row]').forEach((row) => row.classList.remove('opacity-40'));
    });
    fileList.addEventListener('click', (event) => {
      const target = event.target as HTMLElement;
      const removeButton = target.closest<HTMLElement>('[data-remove]');
      if (removeButton) {
        const index = Number(removeButton.dataset.remove);
        const [removed] = state.files.splice(index, 1);
        if (removed) {
          const url = sourceUrls.get(removed);
          if (url) URL.revokeObjectURL(url);
          sourceUrls.delete(removed);
        }
        renderFiles();
        sourcePreview();
        hideResult();
        return;
      }
      const moveButton = target.closest<HTMLElement>('[data-move]');
      if (moveButton) {
        const index = Number(moveButton.dataset.move);
        const direction = Number(moveButton.dataset.direction);
        const next = index + direction;
        if (next < 0 || next >= state.files.length) return;
        const copy = [...state.files];
        [copy[index], copy[next]] = [copy[next], copy[index]];
        state.files = copy;
        renderFiles();
        sourcePreview();
        hideResult();
      }
    });
  }

  renderFiles();
  syncConditional();
  syncSliderOutputs();
  if (tool.autorun && tool.kind !== 'file') void run();
}