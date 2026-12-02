/* PDF runners. Editing lives in pdf-edit, conversion in pdf-convert. */
import type { RunResult, RunContext } from '../../../lib/tools/types';
import { editRunners } from './pdf-edit';
import { convertRunners } from './pdf-convert';
import { pdfExtraRunners } from './pdf-extra';

export const pdfRunners: Record<string, (ctx: RunContext) => Promise<RunResult>> = {
  ...editRunners,
  ...convertRunners,
  ...pdfExtraRunners,
};