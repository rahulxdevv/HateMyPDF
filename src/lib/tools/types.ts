/**
 * Shared types for the HateMyPDF tool engine.
 * These types are erased at build time; nothing here ships to the browser.
 */

export type CategoryId = 'pdf' | 'convert' | 'dev' | 'security' | 'text' | 'seo' | 'math' | 'media' | 'daily';

export type FieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'select'
  | 'range'
  | 'checkbox'
  | 'color'
  | 'date'
  | 'password'
  | 'segmented'
  | 'slider';

export interface FieldOption {
  value: string;
  label: string;
}

export interface Field {
  id: string;
  label: string;
  type: FieldType;
  help?: string;
  placeholder?: string;
  value?: string | number | boolean;
  options?: FieldOption[];
  min?: number;
  max?: number;
  step?: number;
  rows?: number;
  mono?: boolean;
  suffix?: string;
  required?: boolean;
  half?: boolean;
  /** Show the numeric value in a slider field. */
  display?: 'value' | 'percent';
  /** Only show this field when another field has a specific value. */
  when?: { field: string; equals: string | number | boolean };
}

export interface FileSpec {
  accept: string;
  multiple?: boolean;
  label?: string;
  hint?: string;
  minFiles?: number;
}

export interface Tool {
  slug: string;
  name: string;
  category: CategoryId;
  desc: string;
  kind: 'file' | 'text' | 'instant';
  file?: FileSpec;
  fields?: Field[];
  action?: string;
  /** Run once on page load (generators and live inspectors). */
  autorun?: boolean;
  featured?: boolean;
  /** Short display label used in dense navigation menus. */
  short?: string;
  tutorial?: string[];
  /** Load the page with Options first and the upload area beside them. */
  layout?: 'stack' | 'split';
  /** Show a before/after comparison of source and result in the result panel. */
  compare?: 'image' | 'pdf';
  /** Show the source file preview while the user picks options. */
  sourcePreview?: 'image' | 'pdf';
}

export interface Category {
  id: CategoryId;
  name: string;
  hub: string;
  tag: string;
  desc: string;
}

export interface Metric {
  label: string;
  value?: string;
  before?: string;
  after?: string;
  hint?: string;
}

export type RunResult =
  | {
      kind: 'text';
      text: string;
      label?: string;
      meta?: Metric[];
      note?: string;
      downloadName?: string;
      mime?: string;
      language?: string;
    }
  | {
      kind: 'html';
      html: string;
      text?: string;
      label?: string;
      meta?: Metric[];
      note?: string;
      downloadName?: string;
      mime?: string;
    }
  | {
      kind: 'table';
      columns: string[];
      rows: (string | number)[][];
      label?: string;
      meta?: Metric[];
      note?: string;
      downloadName?: string;
      mime?: string;
    }
  | {
      kind: 'file';
      blob: Blob;
      name: string;
      label?: string;
      meta?: Metric[];
      note?: string;
      preview?: 'image' | 'pdf' | 'audio' | 'video' | 'none';
      mime?: string;
    }
  | {
      kind: 'files';
      items: { blob: Blob; name: string; label?: string }[];
      zipName?: string;
      label?: string;
      meta?: Metric[];
      note?: string;
      preview?: 'image' | 'pdf' | 'audio' | 'video' | 'none';
    };

export interface RunContext {
  files: File[];
  values: Record<string, string | number | boolean>;
  progress: (message: string) => void;
  signal: AbortSignal;
}

export type Runner = (ctx: RunContext) => Promise<RunResult>;