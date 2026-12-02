import type { APIRoute } from 'astro';

export const GET: APIRoute = async ({ site }) => {
  const baseUrl = site ? site.origin : 'https://pdf.rahulxdevv.com';

  const content = `User-agent: *
Allow: /

# Plain-text overview for AI assistants
# ${baseUrl}/llms.txt

Sitemap: ${baseUrl}/sitemap.xml
`;

  return new Response(content, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
    },
  });
};