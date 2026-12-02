/* Runtime adapters for generated daily tools. */
import type { RunContext, RunResult } from '../../../lib/tools/types';
import { dailyOps } from '../../../data/tools/generated/daily';

const adapters: Record<string, (ctx: RunContext) => Promise<RunResult>> = {};

for (const entry of dailyOps) {
  adapters[entry.slug] = async (ctx) => {
    const output = entry.run(ctx.values);
    const result = typeof output === 'string' ? { text: output } : output;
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

export const dailyPresetRunners = adapters;
