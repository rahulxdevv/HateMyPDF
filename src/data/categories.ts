import type { Category, CategoryId } from '../lib/tools/types';

export const categories: Category[] = [
  {
    id: 'pdf',
    name: 'PDF Suite',
    hub: '/pdf',
    tag: 'Documents',
    desc: 'Merge, split, compress, protect, sign and convert PDF documents entirely in your browser tab.',
  },
  {
    id: 'convert',
    name: 'Image & Format',
    hub: '/convert',
    tag: 'Images',
    desc: 'Convert, resize, crop, compress and restyle images with canvas pipelines that never upload a byte.',
  },
  {
    id: 'dev',
    name: 'Developer',
    hub: '/dev',
    tag: 'Code',
    desc: 'Formatters, encoders, hashers, token inspectors and generators for everyday engineering work.',
  },
  {
    id: 'security',
    name: 'Security & Keys',
    hub: '/security',
    tag: 'Security',
    desc: 'Encrypt text, verify signatures and generate keys locally, without sending a secret to a server.',
  },
  {
    id: 'text',
    name: 'Text & Data',
    hub: '/text',
    tag: 'Writing',
    desc: 'Count, clean, reshape and convert text, Markdown, CSV and JSON without leaving the page.',
  },
  {
    id: 'seo',
    name: 'Web & SEO',
    hub: '/seo',
    tag: 'Web',
    desc: 'Generate sitemaps, robots rules and social tags, inspect page metadata and look up domains.',
  },
  {
    id: 'math',
    name: 'Math & Finance',
    hub: '/math',
    tag: 'Numbers',
    desc: 'Everyday calculators for percentages, loans, dates, units, statistics and number systems.',
  },
  {
    id: 'media',
    name: 'Audio & Video',
    hub: '/media',
    tag: 'Media',
    desc: 'Trim, convert and extract audio or video frames using the media APIs already inside your browser.',
  },
  {
    id: 'daily',
    name: 'Daily Utilities',
    hub: '/daily',
    tag: 'Everyday',
    desc: 'Passwords, QR codes, barcodes, colours, clocks and small utilities you reach for every day.',
  },
];

export const categoryMap = Object.fromEntries(categories.map((c) => [c.id, c])) as Record<CategoryId, Category>;