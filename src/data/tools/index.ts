import type { CategoryId, Tool } from '../../lib/tools/types';
import { pdfTools } from './pdf';
import { imageTools } from './image';
import { devTools } from './dev';
import { textTools } from './text';
import { seoTools } from './seo';
import { mathTools } from './math';
import { mediaTools } from './media';
import { dailyTools } from './daily';
import { pdfPresetTools } from './generated/pdf';
import { imagePresetTools } from './generated/image';
import { mathPresetTools } from './generated/math';
import { mediaPresetTools } from './generated/media';
import { textPresetTools } from './generated/text';
import { devPresetTools } from './generated/dev';
import { seoPresetTools } from './generated/seo';
import { dailyPresetTools } from './generated/daily';
import { extraTools } from './extra';
import { expandedTools } from './expanded';
import { missingTools } from './missing';

export const tools: Tool[] = [
  ...pdfTools,
  ...pdfPresetTools,
  ...imageTools,
  ...imagePresetTools,
  ...devTools,
  ...devPresetTools,
  ...textTools,
  ...textPresetTools,
  ...seoTools,
  ...seoPresetTools,
  ...mathTools,
  ...mathPresetTools,
  ...mediaTools,
  ...mediaPresetTools,
  ...dailyTools,
  ...dailyPresetTools,
  ...extraTools,
  ...expandedTools,
  ...missingTools,
];

const seen = new Set<string>();
for (const tool of tools) {
  if (seen.has(tool.slug)) throw new Error(`Duplicate tool slug: ${tool.slug}`);
  seen.add(tool.slug);
}

export const toolMap = new Map(tools.map((tool) => [tool.slug, tool]));

export const getTool = (slug: string): Tool | undefined => toolMap.get(slug);

export const toolsByCategory = (category: CategoryId): Tool[] =>
  tools.filter((tool) => tool.category === category);

export const featuredTools = tools.filter((tool) => tool.featured);

export const counts = tools.reduce<Record<string, number>>((acc, tool) => {
  acc[tool.category] = (acc[tool.category] || 0) + 1;
  return acc;
}, {});

export const totalTools = tools.length;

/** Compact lookup table for the client-side favorites and recent panels. */
export const toolIndex: { slug: string; name: string; desc: string }[] = tools.map((tool) => ({ slug: tool.slug, name: tool.name, desc: tool.desc }));

export function relatedTools(slug: string, limit = 3): Tool[] {
  const current = getTool(slug);
  if (!current) return [];
  const same = tools.filter((tool) => tool.category === current.category && tool.slug !== slug);
  const ranked = [...same].sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)));
  return ranked.slice(0, limit);
}

export const categoryOrder: CategoryId[] = ['pdf', 'convert', 'dev', 'security', 'text', 'seo', 'math', 'media', 'daily'];

export function orderedTools(): Tool[] {
  return categoryOrder.flatMap((category) => toolsByCategory(category));
}