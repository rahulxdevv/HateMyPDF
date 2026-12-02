import type { CategoryId, Runner } from '../../lib/tools/types';
import { extraRunners } from './impl/extra';
import { expandedRunners } from './impl/expanded';
import { missingRunners } from './impl/missing';

type RunnerMap = Record<string, Runner>;

const loaders: Record<CategoryId, () => Promise<RunnerMap>> = {
  pdf: () => import('./impl/pdf').then((module) => module.pdfRunners),
  convert: async () => {
    const [image, extras] = await Promise.all([import('./impl/image'), import('./impl/image-extra')]);
    return { ...image.imageRunners, ...extras.imageExtraRunners };
  },
  dev: () => import('./impl/dev').then((module) => module.devRunners),
  security: async () => ({}),
  text: () => import('./impl/text').then((module) => module.textRunners),
  seo: () => import('./impl/web').then((module) => module.webRunners),
  math: () => import('./impl/math').then((module) => module.mathRunners),
  media: () => import('./impl/media').then((module) => module.mediaRunners),
  daily: () => import('./impl/daily').then((module) => module.dailyRunners),
};

export async function runnersFor(category: CategoryId): Promise<RunnerMap> {
  const loader = loaders[category];
  if (!loader) throw new Error('No engine is registered for this category.');
  return { ...extraRunners, ...expandedRunners, ...missingRunners, ...(await loader()) };
}