import type { CategoryId, Field, FieldOption, Tool } from '../../../lib/tools/types';

export type PresetTool = Tool & { runner: string };

export const PDF_FILE = { accept: '.pdf,application/pdf', label: 'PDF document' };
export const IMAGE_FILE = { accept: 'image/*', label: 'Image' };

export function select(id: string, label: string, value: string, options: FieldOption[], extra: Partial<Field> = {}): Field {
  return { id, label, type: 'select', value, options, ...extra };
}

export function text(id: string, label: string, value = '', extra: Partial<Field> = {}): Field {
  return { id, label, type: 'text', value, ...extra };
}

export function number(id: string, label: string, value: number, extra: Partial<Field> = {}): Field {
  return { id, label, type: 'number', value, ...extra };
}

export function range(id: string, label: string, value: number, min: number, max: number, step = 1, suffix = '', extra: Partial<Field> = {}): Field {
  return { id, label, type: 'range', value, min, max, step, suffix, ...extra };
}

export function checkbox(id: string, label: string, value = false, extra: Partial<Field> = {}): Field {
  return { id, label, type: 'checkbox', value, ...extra };
}

export function makeTool(
  category: CategoryId,
  runner: string,
  slug: string,
  name: string,
  desc: string,
  options: { file?: Tool['file']; fields?: Field[]; action?: string; kind?: Tool['kind']; autorun?: boolean } = {},
): PresetTool {
  return {
    slug,
    name,
    category,
    desc,
    kind: options.kind || (options.file ? 'file' : 'text'),
    file: options.file,
    fields: options.fields,
    action: options.action,
    autorun: options.autorun,
    runner,
  };
}

export function aliases(tools: PresetTool[]): Record<string, string> {
  return Object.fromEntries(tools.map((tool) => [tool.slug, tool.runner]));
}
