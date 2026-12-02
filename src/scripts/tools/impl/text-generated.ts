/* Runtime adapters for the focused text operations. */
import type { RunContext, RunResult } from '../../../lib/tools/types';
import { textOps } from '../../../data/tools/generated/text';

const adapters: Record<string, (ctx: RunContext) => Promise<RunResult>> = {};

for (const entry of textOps) {
  adapters[entry.slug] = async (ctx) => {
    const input = String(ctx.values.text ?? '');
    if (!input.trim()) throw new Error('Enter some text first.');
    const output = entry.run(input, ctx.values);
    const result = typeof output === 'string' ? { text: output } : output;
    return {
      kind: 'text',
      text: result.text,
      label: result.label || entry.name,
      meta: result.meta,
      note: result.note,
      downloadName: 'hatemypdf-' + entry.slug + '.txt',
      mime: 'text/plain;charset=utf-8',
    };
  };
}

export const textPresetRunners = adapters;
