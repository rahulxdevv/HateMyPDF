/* Text, markup and tabular data engines. */
import type { Metric, RunContext, RunResult } from '../../../lib/tools/types';
import { csvEscape, escapeHtml, slugify } from '../util';
import { textPresetRunners } from './text-generated';

const s = (value: unknown, fallback = ''): string => (value === undefined || value === null ? fallback : String(value));
const n = (value: unknown, fallback = 0): number => {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  return Number.isFinite(parsed) ? parsed : fallback;
};
const b = (value: unknown, fallback = false): boolean => (typeof value === 'boolean' ? value : value === 'true' ? true : value === 'false' ? false : fallback);

const words = (text: string): string[] => text.match(/[\p{L}\p{N}][\p{L}\p{N}'\u2019-]*/gu) || [];
const sentences = (text: string): string[] => text.split(/(?<=[.!?])\s+/).map((line) => line.trim()).filter(Boolean);

function table(rows: [string, string][], label: string, extra: Metric[] = [], note?: string): RunResult {
  return { kind: 'table', columns: ['Measure', 'Result'], rows, label, meta: extra, note, downloadName: 'hatemypdf-text-stats.csv' };
}

function splitWords(input: string): string[] {
  const spaced = input.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
  return spaced.split(/[^\p{L}\p{N}]+/u).filter(Boolean).map((word) => word.toLowerCase());
}

const SMALL_WORDS = new Set(['a', 'an', 'the', 'and', 'but', 'or', 'for', 'nor', 'on', 'at', 'to', 'of', 'in', 'by', 'as', 'is', 'vs', 'via']);

function caseConvert(input: string, mode: string): string {
  if (mode === 'upper') return input.toUpperCase();
  if (mode === 'lower') return input.toLowerCase();
  if (mode === 'alternating') {
    let index = 0;
    return Array.from(input).map((char) => {
      if (!/[\p{L}]/u.test(char)) return char;
      const value = index % 2 ? char.toLowerCase() : char.toUpperCase();
      index += 1;
      return value;
    }).join('');
  }
  if (mode === 'sentence') {
    const lowered = input.toLowerCase();
    return lowered.replace(/(^|[.!?]\s+)([\p{L}])/gu, (_, prefix, letter) => prefix + letter.toUpperCase());
  }
  if (mode === 'title') {
    const total = words(input).length;
    let index = 0;
    return input.replace(/[\p{L}\p{N}'\u2019]+/gu, (word) => {
      const lower = word.toLowerCase();
      const position = index;
      index += 1;
      if (/[a-z][A-Z]/.test(word) || /^[A-Z]{2,5}$/.test(word)) return word;
      if (position > 0 && position < total - 1 && SMALL_WORDS.has(lower)) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    });
  }
  const parts = splitWords(input);
  if (!parts.length) return '';
  if (mode === 'camel') return parts[0] + parts.slice(1).map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join('');
  if (mode === 'pascal') return parts.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join('');
  if (mode === 'snake') return parts.join('_');
  if (mode === 'kebab') return parts.join('-');
  if (mode === 'constant') return parts.join('_').toUpperCase();
  if (mode === 'dot') return parts.join('.');
  return input;
}

function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else quoted = false;
      } else field += char;
    } else if (char === '"') {
      quoted = true;
    } else if (char === delimiter) {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field.replace(/\r$/, ''));
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  if (field.length || row.length) {
    row.push(field.replace(/\r$/, ''));
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim().length));
}

function detectDelimiter(text: string): string {
  const sample = text.split(/\r?\n/).slice(0, 5).join('\n');
  const counts: Record<string, number> = {
    ',': (sample.match(/,/g) || []).length,
    ';': (sample.match(/;/g) || []).length,
    '\t': (sample.match(/\t/g) || []).length,
    '|': (sample.match(/\|/g) || []).length,
  };
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
}

function toCsv(rows: (string | number)[][], delimiter: string): string {
  return rows.map((row) => row.map((cell) => csvEscape(String(cell ?? '')).replace(/,/g, delimiter === ',' ? ',' : delimiter)).join(delimiter)).join('\n');
}

function flatten(value: unknown, prefix = '', output: Record<string, string> = {}): Record<string, string> {
  if (value === null || value === undefined) {
    output[prefix || 'value'] = '';
  } else if (Array.isArray(value)) {
    output[prefix || 'value'] = value.map((item) => (typeof item === 'object' ? JSON.stringify(item) : String(item))).join('; ');
  } else if (typeof value === 'object') {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) flatten(child, prefix ? prefix + '.' + key : key, output);
  } else {
    output[prefix || 'value'] = String(value);
  }
  return output;
}

function markdownToHtml(markdown: string): string {
  const codeBlocks: string[] = [];
  let text = markdown.replace(/\r\n/g, '\n');
  text = text.replace(/```([\w-]*)\n([\s\S]*?)```/g, (_, language, code) => {
    const index = codeBlocks.length;
    codeBlocks.push('<pre><code' + (language ? ' data-language="' + escapeHtml(language) + '"' : '') + '>' + escapeHtml(code.replace(/\n$/, '')) + '</code></pre>');
    return '\u0000CODE' + index + '\u0000';
  });
  const inline = (value: string): string => escapeHtml(value)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" loading="lazy">')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" rel="noopener noreferrer">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_]+)__/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>')
    .replace(/  \n/g, '<br>');
  const lines = text.split('\n');
  const out: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  let paragraph: string[] = [];
  const flushParagraph = () => {
    if (paragraph.length) {
      out.push('<p>' + inline(paragraph.join(' ')) + '</p>');
      paragraph = [];
    }
  };
  const closeList = () => {
    if (list) {
      out.push('</' + list + '>');
      list = null;
    }
  };
  for (const line of lines) {
    const codeMatch = /^\u0000CODE(\d+)\u0000$/.exec(line.trim());
    if (codeMatch) {
      flushParagraph();
      closeList();
      out.push(codeBlocks[Number(codeMatch[1])]);
      continue;
    }
    if (/^\s*$/.test(line)) {
      flushParagraph();
      closeList();
      continue;
    }
    if (/^\s*(---+|\*\*\*+|___+)\s*$/.test(line)) {
      flushParagraph();
      closeList();
      out.push('<hr>');
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      flushParagraph();
      closeList();
      const level = heading[1].length;
      out.push('<h' + level + '>' + inline(heading[2]) + '</h' + level + '>');
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      flushParagraph();
      closeList();
      out.push('<blockquote>' + inline(line.replace(/^\s*>\s?/, '')) + '</blockquote>');
      continue;
    }
    const unordered = /^\s*[-*+]\s+(.*)$/.exec(line);
    const ordered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (unordered || ordered) {
      flushParagraph();
      const kind = unordered ? 'ul' : 'ol';
      if (list !== kind) {
        closeList();
        out.push('<' + kind + '>');
        list = kind;
      }
      out.push('<li>' + inline((unordered || ordered)![1]) + '</li>');
      continue;
    }
    paragraph.push(line.trim());
  }
  flushParagraph();
  closeList();
  return out.join('\n');
}

function wrapHtml(title: string, body: string): string {
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' + escapeHtml(title) + '</title><style>' +
    ':root{color-scheme:light}*{box-sizing:border-box}body{margin:0;background:#f4f5f4;color:#0E0F10;font:16px/1.7 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}' +
    'main{max-width:760px;margin:0 auto;padding:36px 24px;background:#fff}h1,h2,h3,h4{line-height:1.25;margin:1.4em 0 .5em}h1{font-size:2rem}h2{font-size:1.5rem}h3{font-size:1.2rem}' +
    'p,li{color:#26282a}pre{background:#0E0F10;color:#e8f5ec;padding:16px;border-radius:8px;overflow:auto}code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.9em}' +
    'blockquote{margin:1em 0;padding:.5em 1em;border-left:3px solid #22c55e;background:#f0fdf4;color:#14532d}a{color:#0d6e38}hr{border:0;border-top:1px solid #e5e7eb;margin:2em 0}' +
    'img{max-width:100%;height:auto}@media(max-width:600px){main{padding:22px 16px}}</style></head><body><main>' + body + '</main></body></html>';
}

export const textRunners: Record<string, (ctx: RunContext) => Promise<RunResult>> = {
  async 'word-counter'(ctx) {
    const input = s(ctx.values.input);
    const list = words(input);
    const chars = Array.from(input).length;
    const lines = input ? input.split(/\r?\n/).length : 0;
    const paragraphs = input.split(/\n\s*\n/).filter((part) => part.trim()).length;
    const sentenceList = sentences(input);
    const reading = Math.max(1, Math.ceil(list.length / 220));
    return table([
      ['Words', list.length.toLocaleString()],
      ['Characters', chars.toLocaleString()],
      ['Characters without spaces', input.replace(/\s/g, '').length.toLocaleString()],
      ['Sentences', sentenceList.length.toLocaleString()],
      ['Paragraphs', paragraphs.toLocaleString()],
      ['Lines', lines.toLocaleString()],
      ['Unique words', new Set(list.map((word) => word.toLowerCase())).size.toLocaleString()],
      ['Reading time', reading + ' min at 220 wpm'],
    ], 'Text statistics', [{ label: 'Words', value: String(list.length) }]);
  },

  async 'character-counter'(ctx) {
    const input = s(ctx.values.input);
    const chars = Array.from(input);
    return table([
      ['Characters', chars.length.toLocaleString()],
      ['Without spaces', input.replace(/\s/g, '').length.toLocaleString()],
      ['Letters', chars.filter((char) => /\p{L}/u.test(char)).length.toLocaleString()],
      ['Digits', chars.filter((char) => /\p{N}/u.test(char)).length.toLocaleString()],
      ['Spaces', chars.filter((char) => /\s/.test(char)).length.toLocaleString()],
      ['Lines', (input ? input.split(/\r?\n/).length : 0).toLocaleString()],
      ['UTF-8 bytes', new TextEncoder().encode(input).length.toLocaleString()],
    ], 'Character statistics');
  },

  async 'sentence-counter'(ctx) {
    const input = s(ctx.values.input);
    const list = sentences(input);
    const listWords = words(input);
    return table([
      ['Sentences', list.length.toLocaleString()],
      ['Words', listWords.length.toLocaleString()],
      ['Average words per sentence', list.length ? (listWords.length / list.length).toFixed(1) : '0'],
      ['Longest sentence', list.length ? String(Math.max(...list.map((sentence) => words(sentence).length))) + ' words' : '0'],
      ['Shortest sentence', list.length ? String(Math.min(...list.map((sentence) => words(sentence).length))) + ' words' : '0'],
    ], 'Sentence statistics');
  },

  async 'reading-time'(ctx) {
    const input = s(ctx.values.input);
    const wpm = Math.max(60, n(ctx.values.wpm, 220));
    const list = words(input);
    const minutes = list.length / wpm;
    const formatted = minutes < 1 ? Math.max(1, Math.round(minutes * 60)) + ' seconds' : Math.floor(minutes) + ' min ' + Math.round((minutes % 1) * 60) + ' s';
    return table([
      ['Reading time', formatted],
      ['Speaking time', Math.ceil(list.length / 130) + ' min at 130 wpm'],
      ['Words', list.length.toLocaleString()],
      ['Sentences', sentences(input).length.toLocaleString()],
    ], 'Reading estimate', [{ label: 'Reading time', value: formatted }]);
  },

  async 'case-converter'(ctx) {
    const output = caseConvert(s(ctx.values.input), s(ctx.values.mode, 'title'));
    return { kind: 'text', text: output, label: 'Converted text', downloadName: 'hatemypdf-case.txt', mime: 'text/plain' };
  },
  async 'camel-case-converter'(ctx) {
    return { kind: 'text', text: caseConvert(s(ctx.values.input), 'camel'), label: 'camelCase', downloadName: 'hatemypdf-case.txt', mime: 'text/plain' };
  },
  async 'pascal-case-converter'(ctx) {
    return { kind: 'text', text: caseConvert(s(ctx.values.input), 'pascal'), label: 'PascalCase', downloadName: 'hatemypdf-case.txt', mime: 'text/plain' };
  },
  async 'snake-case-converter'(ctx) {
    return { kind: 'text', text: caseConvert(s(ctx.values.input), 'snake'), label: 'snake_case', downloadName: 'hatemypdf-case.txt', mime: 'text/plain' };
  },
  async 'kebab-case-converter'(ctx) {
    return { kind: 'text', text: caseConvert(s(ctx.values.input), 'kebab'), label: 'kebab-case', downloadName: 'hatemypdf-case.txt', mime: 'text/plain' };
  },
  async 'constant-case-converter'(ctx) {
    return { kind: 'text', text: caseConvert(s(ctx.values.input), 'constant'), label: 'CONSTANT_CASE', downloadName: 'hatemypdf-case.txt', mime: 'text/plain' };
  },
  async 'title-case-converter'(ctx) {
    return { kind: 'text', text: caseConvert(s(ctx.values.input), 'title'), label: 'Title Case', downloadName: 'hatemypdf-case.txt', mime: 'text/plain' };
  },

  async 'duplicate-line-remover'(ctx) {
    const ignoreCase = b(ctx.values.ignoreCase, false);
    const trim = b(ctx.values.trim, true);
    const seen = new Set<string>();
    const lines = s(ctx.values.input).replace(/\r\n/g, '\n').split('\n');
    const output = lines.filter((line) => {
      const key = ignoreCase ? line.toLowerCase() : line;
      const normalised = trim ? key.trim() : key;
      if (seen.has(normalised)) return false;
      seen.add(normalised);
      return true;
    });
    return {
      kind: 'text', text: output.join('\n'), label: 'Unique lines', downloadName: 'hatemypdf-lines.txt', mime: 'text/plain',
      meta: [{ label: 'Lines in', value: String(lines.length) }, { label: 'Lines out', value: String(output.length) }, { label: 'Removed', value: String(lines.length - output.length) }],
    };
  },

  async 'line-sorter'(ctx) {
    let lines = s(ctx.values.input).replace(/\r\n/g, '\n').split('\n');
    const mode = s(ctx.values.mode, 'asc');
    if (mode === 'asc') lines.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
    else if (mode === 'desc') lines.sort((a, b) => b.localeCompare(a, undefined, { numeric: true, sensitivity: 'base' }));
    else if (mode === 'numeric') lines.sort((a, b) => (Number.parseFloat(a) || 0) - (Number.parseFloat(b) || 0));
    else if (mode === 'length') lines.sort((a, b) => a.length - b.length);
    else lines.reverse();
    if (b(ctx.values.unique, false)) lines = Array.from(new Set(lines));
    return {
      kind: 'text', text: lines.join('\n'), label: 'Sorted lines', downloadName: 'hatemypdf-sorted.txt', mime: 'text/plain',
      meta: [{ label: 'Lines', value: String(lines.length) }, { label: 'Order', value: mode }],
    };
  },

  async 'reverse-lines'(ctx) {
    const lines = s(ctx.values.input).replace(/\r\n/g, '\n').split('\n').reverse();
    return { kind: 'text', text: lines.join('\n'), label: 'Reversed lines', downloadName: 'hatemypdf-reversed.txt', mime: 'text/plain', meta: [{ label: 'Lines', value: String(lines.length) }] };
  },

  async 'shuffle-lines'(ctx) {
    const lines = s(ctx.values.input).replace(/\r\n/g, '\n').split('\n');
    const random = new Uint32Array(lines.length);
    crypto.getRandomValues(random);
    for (let i = lines.length - 1; i > 0; i -= 1) {
      const j = random[i] % (i + 1);
      [lines[i], lines[j]] = [lines[j], lines[i]];
    }
    return { kind: 'text', text: lines.join('\n'), label: 'Shuffled lines', downloadName: 'hatemypdf-shuffled.txt', mime: 'text/plain', meta: [{ label: 'Lines', value: String(lines.length) }] };
  },

  async 'remove-empty-lines'(ctx) {
    const input = s(ctx.values.input).replace(/\r\n/g, '\n');
    const lines = input.split('\n');
    const output = lines.filter((line) => line.trim().length);
    return {
      kind: 'text', text: output.join('\n'), label: 'Cleaned text', downloadName: 'hatemypdf-clean.txt', mime: 'text/plain',
      meta: [{ label: 'Lines in', value: String(lines.length) }, { label: 'Lines out', value: String(output.length) }],
    };
  },

  async 'trim-whitespace'(ctx) {
    let lines = s(ctx.values.input).replace(/\r\n/g, '\n').split('\n').map((line) => line.trim());
    if (b(ctx.values.collapse, true)) lines = lines.map((line) => line.replace(/[ \t]{2,}/g, ' '));
    if (b(ctx.values.empty, false)) lines = lines.filter(Boolean);
    return { kind: 'text', text: lines.join('\n'), label: 'Trimmed text', downloadName: 'hatemypdf-trimmed.txt', mime: 'text/plain' };
  },

  async 'number-lines'(ctx) {
    const lines = s(ctx.values.input).replace(/\r\n/g, '\n').split('\n');
    const start = n(ctx.values.start, 1);
    const separator = s(ctx.values.separator, '. ');
    const pad = b(ctx.values.pad, false);
    const width = String(start + lines.length - 1).length;
    const output = lines.map((line, index) => {
      const value = start + index;
      return (pad ? String(value).padStart(width, '0') : String(value)) + separator + line;
    });
    return { kind: 'text', text: output.join('\n'), label: 'Numbered lines', downloadName: 'hatemypdf-numbered.txt', mime: 'text/plain', meta: [{ label: 'Lines', value: String(lines.length) }] };
  },

  async 'reverse-text'(ctx) {
    const input = s(ctx.values.input);
    const mode = s(ctx.values.mode, 'chars');
    let output: string;
    if (mode === 'words') output = input.split(/(\s+)/).reverse().join('');
    else if (mode === 'lines') output = input.replace(/\r\n/g, '\n').split('\n').reverse().join('\n');
    else output = Array.from(input).reverse().join('');
    return { kind: 'text', text: output, label: 'Reversed text', downloadName: 'hatemypdf-reversed.txt', mime: 'text/plain' };
  },

  async 'find-replace'(ctx) {
    const input = s(ctx.values.input);
    let find = s(ctx.values.find);
    if (!find) throw new Error('Enter the text you want to find.');
    const replacement = s(ctx.values.replace);
    const regex = b(ctx.values.regex, false);
    const ignoreCase = b(ctx.values.ignoreCase, false);
    let output: string;
    let count = 0;
    if (regex) {
      const flags = 'g' + (ignoreCase ? 'i' : '');
      let pattern: RegExp;
      try {
        pattern = new RegExp(find, flags);
      } catch (error) {
        throw new Error('That regular expression is not valid: ' + (error as Error).message);
      }
      output = input.replace(pattern, (...args) => {
        count += 1;
        return replacement.replace(/\$(\d)/g, (_, index) => String(args[Number(index)] ?? ''));
      });
    } else {
      if (!find) return { kind: 'text', text: input, label: 'Unchanged text' };
      if (ignoreCase) {
        const pattern = new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
        output = input.replace(pattern, () => {
          count += 1;
          return replacement;
        });
      } else {
        output = input.split(find).join(replacement);
        count = input.split(find).length - 1;
      }
    }
    return {
      kind: 'text', text: output, label: 'Replaced text', downloadName: 'hatemypdf-replaced.txt', mime: 'text/plain',
      meta: [{ label: 'Matches replaced', value: String(count) }, { label: 'Characters', value: String(output.length) }],
    };
  },

  async 'slug-generator'(ctx) {
    const input = s(ctx.values.input);
    const separator = s(ctx.values.separator, '-');
    const output = slugify(input, separator);
    return {
      kind: 'text', text: output, label: 'URL slug', downloadName: 'hatemypdf-slug.txt', mime: 'text/plain',
      meta: [{ label: 'Length', value: String(output.length) }, { label: 'Separator', value: separator === '-' ? 'hyphen' : 'underscore' }],
    };
  },

  async 'word-frequency'(ctx) {
    const input = s(ctx.values.input);
    const limit = Math.max(1, n(ctx.values.limit, 20));
    const stopWords = new Set('the a an and or but if of to in on for with as at by from is are was were be been being it this that these those i you he she we they them his her its our your not no do does did have has had can will would should could about into over after before under above than then so such own same very just also more most other some any each few both all'.split(' '));
    const ignore = b(ctx.values.stopWords, true);
    const counts = new Map<string, number>();
    for (const word of words(input.toLowerCase())) {
      if (ignore && stopWords.has(word)) continue;
      counts.set(word, (counts.get(word) || 0) + 1);
    }
    const rows = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).slice(0, limit);
    const total = Array.from(counts.values()).reduce((sum, value) => sum + value, 0);
    return {
      kind: 'table', columns: ['Word', 'Count', 'Share'],
      rows: rows.map(([word, count]) => [word, String(count), total ? ((count / total) * 100).toFixed(1) + '%' : '0%']),
      label: 'Most frequent words',
      meta: [{ label: 'Unique words', value: String(counts.size) }, { label: 'Words counted', value: String(total) }],
      downloadName: 'hatemypdf-word-frequency.csv',
    };
  },

  async 'strip-html-tags'(ctx) {
    const input = s(ctx.values.input);
    let output = '';
    if (typeof DOMParser !== 'undefined') {
      const doc = new DOMParser().parseFromString(input, 'text/html');
      doc.querySelectorAll('script,style,noscript,template').forEach((node) => node.remove());
      doc.querySelectorAll('br,p,div,li,h1,h2,h3,h4,h5,h6,tr,blockquote,pre').forEach((node) => node.append('\n'));
      output = (doc.body.textContent || '').replace(/\n{3,}/g, '\n\n').replace(/[ \t]{2,}/g, ' ').trim();
    } else {
      output = input.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ').replace(/\s{2,}/g, ' ').trim();
    }
    return { kind: 'text', text: output, label: 'Plain text', downloadName: 'hatemypdf-plain.txt', mime: 'text/plain', meta: [{ label: 'Characters', value: String(output.length) }, { label: 'Words', value: String(words(output).length) }] };
  },

  async 'extract-urls'(ctx) {
    const input = s(ctx.values.input);
    const found = input.match(/https?:\/\/[^\s<>"')\]]+/gi) || [];
    const unique = Array.from(new Set(found.map((url) => url.replace(/[.,;:!?]+$/, ''))));
    if (!unique.length) return { kind: 'text', text: 'No URLs were found in this text.', label: 'No matches' };
    return {
      kind: 'text', text: unique.join('\n'), label: 'Extracted URLs', downloadName: 'hatemypdf-urls.txt', mime: 'text/plain',
      meta: [{ label: 'URLs found', value: String(unique.length) }, { label: 'Duplicates removed', value: String(found.length - unique.length) }],
    };
  },

  async 'extract-emails'(ctx) {
    const input = s(ctx.values.input);
    const found = input.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [];
    const unique = Array.from(new Set(found.map((email) => email.toLowerCase())));
    if (!unique.length) return { kind: 'text', text: 'No email addresses were found in this text.', label: 'No matches' };
    return {
      kind: 'text', text: unique.join('\n'), label: 'Extracted emails', downloadName: 'hatemypdf-emails.txt', mime: 'text/plain',
      meta: [{ label: 'Addresses', value: String(unique.length) }, { label: 'Duplicates removed', value: String(found.length - unique.length) }],
    };
  },

  async 'text-cleaner'(ctx) {
    let output = s(ctx.values.input);
    if (b(ctx.values.quotes, true)) {
      output = output.replace(/[\u2018\u2019\u201a\u201b]/g, "'").replace(/[\u201c\u201d\u201e\u201f]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...');
    }
    if (b(ctx.values.invisible, true)) output = output.replace(/[\u200B-\u200D\u2060\uFEFF]/g, '');
    if (b(ctx.values.spaces, true)) output = output.replace(/\s+([,.;:!?])/g, '$1').replace(/([,.;:!?])(?=[^\s\d])/g, '$1 ');
    output = output.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/[ \t]+$/gm, '');
    return {
      kind: 'text', text: output, label: 'Clean text', downloadName: 'hatemypdf-clean.txt', mime: 'text/plain',
      meta: [{ label: 'Characters', value: String(output.length) }, { label: 'Words', value: String(words(output).length) }],
    };
  },

  async 'lorem-generator'(ctx) {
    const bank = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat duis aute irure in reprehenderit voluptate velit esse cillum eu fugiat nulla pariatur excepteur sint occaecat cupidatat non proident sunt culpa qui officia deserunt mollit anim id est laborum'.split(' ');
    const paragraphs = Math.max(1, Math.min(20, Math.round(n(ctx.values.paragraphs, 3))));
    const maxSentences = Math.max(1, Math.min(12, Math.round(n(ctx.values.sentences, 5))));
    const starts = b(ctx.values.start, true);
    const randomIndex = (max: number) => {
      const array = new Uint32Array(1);
      crypto.getRandomValues(array);
      return array[0] % max;
    };
    const output: string[] = [];
    for (let p = 0; p < paragraphs; p += 1) {
      const count = 3 + randomIndex(Math.max(1, maxSentences - 2));
      const parts: string[] = [];
      for (let sentence = 0; sentence < count; sentence += 1) {
        const length = 8 + randomIndex(10);
        const sentenceWords: string[] = [];
        for (let word = 0; word < length; word += 1) sentenceWords.push(bank[randomIndex(bank.length)]);
        if (p === 0 && sentence === 0 && starts) sentenceWords.splice(0, 5, 'lorem', 'ipsum', 'dolor', 'sit', 'amet');
        const value = sentenceWords.join(' ');
        parts.push(value.charAt(0).toUpperCase() + value.slice(1) + '.');
      }
      output.push(parts.join(' '));
    }
    return {
      kind: 'text', text: output.join('\n\n'), label: 'Lorem ipsum', downloadName: 'hatemypdf-lorem.txt', mime: 'text/plain',
      meta: [{ label: 'Paragraphs', value: String(paragraphs) }, { label: 'Words', value: String(words(output.join(' ')).length) }],
    };
  },

  async 'markdown-to-html'(ctx) {
    const input = s(ctx.values.input);
    const body = markdownToHtml(input);
    if (!b(ctx.values.preview, true)) {
      return { kind: 'text', text: body, label: 'HTML source', downloadName: 'hatemypdf-markdown.html', mime: 'text/html', language: 'html' };
    }
    return {
      kind: 'html', html: wrapHtml('Markdown preview', body), label: 'Rendered preview',
      downloadName: 'hatemypdf-markdown.html', mime: 'text/html',
      meta: [{ label: 'Headings', value: String((body.match(/<h[1-6]/g) || []).length) }, { label: 'Characters', value: String(input.length) }],
      note: 'Download gives you a complete, self-contained HTML file with the styles shown above.',
    };
  },

  async 'csv-to-json'(ctx) {
    const input = s(ctx.values.input);
    const delimiterChoice = s(ctx.values.delimiter, 'auto');
    const delimiter = delimiterChoice === 'auto' ? detectDelimiter(input) : delimiterChoice;
    const rows = parseDelimited(input, delimiter);
    if (!rows.length) throw new Error('No rows were found in this CSV data.');
    const header = b(ctx.values.header, true);
    let data: unknown;
    if (header) {
      const columns = rows[0].map((column, index) => column.trim() || 'column_' + (index + 1));
      data = rows.slice(1).map((row) => Object.fromEntries(columns.map((column, index) => [column, row[index] ?? ''])));
    } else {
      data = rows;
    }
    const pretty = b(ctx.values.pretty, true);
    const text = JSON.stringify(data, null, pretty ? 2 : 0);
    return {
      kind: 'text', text, label: 'JSON output', downloadName: 'hatemypdf-data.json', mime: 'application/json', language: 'json',
      meta: [{ label: 'Rows', value: String(rows.length - (header ? 1 : 0)) }, { label: 'Delimiter', value: delimiter === '\t' ? 'tab' : delimiter }],
    };
  },

  async 'json-to-csv'(ctx) {
    const input = s(ctx.values.input);
    let data: unknown;
    try {
      data = JSON.parse(input);
    } catch (error) {
      throw new Error('That JSON is not valid: ' + (error as Error).message);
    }
    const list = Array.isArray(data) ? data : typeof data === 'object' && data !== null ? [data] : null;
    if (!list) throw new Error('Wrap the values in an array of objects to convert to CSV.');
    const flat = list.map((item) => flatten(item));
    const columns = Array.from(new Set(flat.flatMap((row) => Object.keys(row))));
    const delimiter = s(ctx.values.delimiter, ',');
    const rows: string[][] = [columns, ...flat.map((row) => columns.map((column) => row[column] ?? ''))];
    const text = toCsv(rows, delimiter);
    return {
      kind: 'text', text, label: 'CSV output', downloadName: 'hatemypdf-data.csv', mime: 'text/csv',
      meta: [{ label: 'Rows', value: String(list.length) }, { label: 'Columns', value: String(columns.length) }],
    };
  },

  async 'csv-delimiter-converter'(ctx) {
    const input = s(ctx.values.input);
    const fromChoice = s(ctx.values.from, 'auto');
    const from = fromChoice === 'auto' ? detectDelimiter(input) : fromChoice;
    const to = s(ctx.values.to, '\t');
    const rows = parseDelimited(input, from);
    if (!rows.length) throw new Error('No rows were found in this data.');
    const text = rows.map((row) => row.map((cell) => (cell.includes(to) || cell.includes('"') || cell.includes('\n') ? '"' + cell.replace(/"/g, '""') + '"' : cell)).join(to)).join('\n');
    return {
      kind: 'text', text, label: 'Converted data', downloadName: 'hatemypdf-converted.csv', mime: 'text/csv',
      meta: [{ label: 'Rows', value: String(rows.length) }, { label: 'Output delimiter', value: to === '\t' ? 'tab' : to }],
    };
  },

  async 'json-to-xml'(ctx) {
    let data: unknown;
    try {
      data = JSON.parse(s(ctx.values.input));
    } catch (error) {
      throw new Error('That JSON is not valid: ' + (error as Error).message);
    }
    const root = s(ctx.values.root, 'root').replace(/[^A-Za-z0-9_.-]/g, '') || 'root';
    const build = (value: unknown, name: string, depth: number): string => {
      const pad = '  '.repeat(depth);
      const tag = name.replace(/[^A-Za-z0-9_.-]/g, '_');
      if (Array.isArray(value)) return value.map((item) => build(item, tag, depth)).join('\n');
      if (value === null || value === undefined) return pad + '<' + tag + '/>';
      if (typeof value === 'object') {
        const children = Object.entries(value as Record<string, unknown>).map(([key, child]) => build(child, key, depth + 1)).join('\n');
        return pad + '<' + tag + '>\n' + children + '\n' + pad + '</' + tag + '>';
      }
      return pad + '<' + tag + '>' + escapeHtml(String(value)) + '</' + tag + '>';
    };
    const text = '<?xml version="1.0" encoding="UTF-8"?>\n' + build(data, root, 0);
    return {
      kind: 'text', text, label: 'XML output', downloadName: 'hatemypdf-data.xml', mime: 'application/xml', language: 'xml',
      meta: [{ label: 'Root element', value: root }, { label: 'Size', value: String(text.length) + ' chars' }],
    };
  },

  async 'xml-to-json'(ctx) {
    const input = s(ctx.values.input).trim();
    if (!input) throw new Error('Paste some XML first.');
    if (typeof DOMParser === 'undefined') throw new Error('XML parsing is not available in this browser.');
    const doc = new DOMParser().parseFromString(input, 'application/xml');
    const error = doc.querySelector('parsererror');
    if (error) throw new Error('That XML is not valid: ' + (error.textContent || '').slice(0, 160));
    const convert = (element: Element): unknown => {
      const children = Array.from(element.children);
      if (!children.length) {
        const text = (element.textContent || '').trim();
        if (!element.attributes.length) return text;
        const value: Record<string, unknown> = { '#text': text };
        for (const attribute of Array.from(element.attributes)) value['@' + attribute.name] = attribute.value;
        return value;
      }
      const result: Record<string, unknown> = {};
      for (const attribute of Array.from(element.attributes)) result['@' + attribute.name] = attribute.value;
      for (const child of children) {
        const key = child.tagName;
        const value = convert(child);
        if (key in result) {
          if (Array.isArray(result[key])) (result[key] as unknown[]).push(value);
          else result[key] = [result[key], value];
        } else result[key] = value;
      }
      if (!children.length && element.textContent?.trim()) result['#text'] = element.textContent.trim();
      return result;
    };
    const data = { [doc.documentElement.tagName]: convert(doc.documentElement) };
    const text = JSON.stringify(data, null, 2);
    return {
      kind: 'text', text, label: 'JSON output', downloadName: 'hatemypdf-data.json', mime: 'application/json', language: 'json',
      meta: [{ label: 'Root element', value: doc.documentElement.tagName }, { label: 'Size', value: String(text.length) + ' chars' }],
    };
  },
};

Object.assign(textRunners, textPresetRunners);