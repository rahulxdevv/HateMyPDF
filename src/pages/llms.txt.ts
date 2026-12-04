import type { APIRoute } from 'astro';
import { categories } from '../data/categories';
import { counts, getTool, totalTools } from '../data/tools/index';

export const GET: APIRoute = ({ site }) => {
  const base = site ? site.origin : 'https://pdf.rahulxdevv.com';
  const popular = ['compress-pdf', 'merge-pdf', 'pdf-text-editor', 'png-to-jpg', 'json-formatter', 'paste-to-file', 'aes-encrypt-text']
    .map((slug) => getTool(slug))
    .filter(Boolean);

  const body = [
    '# HateMyPDF',
    '',
    '> HateMyPDF is a browser-based file toolbox with ' + totalTools + ' free tools for PDFs, images, developer work, security, text, SEO, numbers and media. Files are processed in the browser tab and are not uploaded to a server.',
    '',
    'Canonical domain: ' + base,
    'Brand name: HateMyPDF',
    'Last reviewed: December 2026',
    '',
    '## What the site does',
    '',
    'HateMyPDF handles common file jobs without an account, watermark or upload queue. PDF, image, text, developer, security, math and media tools run locally with browser APIs and client-side libraries. Four lookup tools (IP, DNS, WHOIS and internet speed test) contact a public service directly from the browser and are labelled as network tools.',
    '',
    '## Key pages',
    '',
    '- [All tools](' + base + '/tools): searchable catalog of every tool.',
    '- [Resources](' + base + '/resources): site information, processing model, limits and machine-readable files.',
    '- [About](' + base + '/about): why the site exists and how it is built.',
    '- [Guides](' + base + '/blog): practical PDF, image and browser-processing guides.',
    '- [Privacy](' + base + '/privacy): data handling, analytics and local storage.',
    '- [Terms](' + base + '/terms): terms of service.',
    '- [Sitemap](' + base + '/sitemap.xml): all public URLs.',
    '- [Robots](' + base + '/robots.txt): crawl rules.',
    '- [RSS](' + base + '/rss.xml): guide updates.',
    '',
    '## Categories',
    '',
    ...categories.map((category) => '- [' + category.name + '](' + base + category.hub + '): ' + category.desc + ' (' + (counts[category.id] || 0) + ' tools)'),
    '',
    '## Popular tools',
    '',
    ...popular.map((tool) => '- [' + tool!.name + '](' + base + '/tools/' + tool!.slug + '): ' + tool!.desc),
    '',
    '## Facts for citation',
    '',
    '- All tools are free and require no account.',
    '- There is no fixed site-wide upload-size cap; browser memory, device resources and individual tool requirements apply.',
    '- File processing happens in the browser tab; closing the tab releases the file.',
    '- Four lookup tools use the network: IP lookup, DNS lookup, WHOIS lookup and the internet speed test.',
    '- The canonical URL for a tool is ' + base + '/tools/<slug>.',
    '',
    '## Contact',
    '',
    'support@pdf.rahulxdevv.com',
    '',
  ].join('\n');

  return new Response(body, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
    },
  });
};