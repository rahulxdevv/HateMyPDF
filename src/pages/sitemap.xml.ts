import type { APIRoute } from 'astro';
import { categories } from '../data/categories';
import { tools } from '../data/tools/index';

export const GET: APIRoute = async ({ site }) => {
  const baseUrl = site ? site.origin : 'https://pdf.rahulxdevv.com';

  const mainPages = [
    '',
    '/tools',
    ...categories.map((category) => category.hub),
    '/resources',
    '/about',
    '/blog',
    '/privacy',
    '/terms',
  ];

  const toolPaths = tools.map((tool) => '/tools/' + tool.slug);

  const today = new Date().toISOString().split('T')[0];

  const urlsXml = [
    ...mainPages.map(
      (path) => `
    <url>
      <loc>${baseUrl}${path}</loc>
      <lastmod>${today}</lastmod>
      <changefreq>daily</changefreq>
      <priority>${path === '' ? '1.0' : '0.9'}</priority>
    </url>`
    ),
    ...toolPaths.map(
      (path) => `
    <url>
      <loc>${baseUrl}${path}</loc>
      <lastmod>${today}</lastmod>
      <changefreq>weekly</changefreq>
      <priority>0.85</priority>
    </url>`
    ),
  ].join('');

  const sitemapContent = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urlsXml}
</urlset>`;

  return new Response(sitemapContent, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
    },
  });
};