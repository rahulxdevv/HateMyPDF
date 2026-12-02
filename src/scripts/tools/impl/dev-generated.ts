/* Runtime adapters for generated developer utilities. */
import type { RunContext, RunResult } from '../../../lib/tools/types';
import { devOps } from '../../../data/tools/generated/dev';

const adapters: Record<string, (ctx: RunContext) => Promise<RunResult>> = {};

for (const entry of devOps) {
  adapters[entry.slug] = async (ctx) => {
    const output = entry.run(ctx.values);
    const result = typeof output === 'string' ? { text: output } : output;
    if (!result.text && result.text !== '') throw new Error('Nothing was produced. Check the input and try again.');
    return {
      kind: 'text',
      text: result.text,
      label: result.label || entry.name,
      note: result.note,
      downloadName: 'hatemypdf-' + entry.slug + '.txt',
      mime: 'text/plain;charset=utf-8',
    };
  };
}

export const devPresetRunners = adapters;
