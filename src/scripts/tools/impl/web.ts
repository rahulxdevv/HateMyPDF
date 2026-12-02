/* Search and network utilities. Network lookups run directly from the browser. */
import type { Metric, RunContext, RunResult } from '../../../lib/tools/types';
import { seoPresetRunners } from './seo-generated';
import { escapeHtml } from '../util';

const s = (value: unknown, fallback = ''): string => (value === undefined || value === null ? fallback : String(value));
const b = (value: unknown, fallback = false): boolean => (typeof value === 'boolean' ? value : value === 'true' ? true : value === 'false' ? false : fallback);

function table(rows: (string | number)[][], columns: string[], label: string, meta: Metric[] = [], note?: string, downloadName?: string): RunResult {
  return { kind: 'table', columns, rows, label, meta, note, downloadName };
}

function textResult(text: string, label: string, language: string, downloadName: string, mime: string, meta: Metric[] = [], note?: string): RunResult {
  return { kind: 'text', text, label, language, downloadName, mime, meta, note };
}

function attribute(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function absoluteUrl(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed) throw new Error('Enter ' + label + '.');
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error('That ' + label + ' is not a valid absolute URL.');
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only http and https URLs are supported.');
  return url.toString();
}

function xmlEscape(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

type Asn1 = { tag: number; contentStart: number; contentEnd: number; children: Asn1[] };

function parseAsn1(bytes: Uint8Array, offset = 0, limit = bytes.length): Asn1 {
  if (offset + 2 > limit) throw new Error('The certificate data ends unexpectedly.');
  const tag = bytes[offset];
  let cursor = offset + 1;
  let length = bytes[cursor++];
  if (length & 0x80) {
    const count = length & 0x7f;
    if (!count || count > 4 || cursor + count > limit) throw new Error('The certificate uses an unsupported length encoding.');
    length = 0;
    for (let index = 0; index < count; index += 1) length = (length << 8) | bytes[cursor++];
  }
  const contentStart = cursor;
  const contentEnd = contentStart + length;
  if (contentEnd > limit) throw new Error('The certificate data is truncated.');
  const node: Asn1 = { tag, contentStart, contentEnd, children: [] };
  const constructed = (tag & 0x20) !== 0;
  if (constructed) {
    let childOffset = contentStart;
    while (childOffset < contentEnd) {
      const child = parseAsn1(bytes, childOffset, contentEnd);
      node.children.push(child);
      childOffset = child.contentEnd;
    }
  }
  return node;
}

function asnBytes(bytes: Uint8Array, node: Asn1): Uint8Array {
  return bytes.subarray(node.contentStart, node.contentEnd);
}

function asnText(bytes: Uint8Array, node: Asn1): string {
  return new TextDecoder('utf-8').decode(asnBytes(bytes, node));
}

function asnOid(bytes: Uint8Array, node: Asn1): string {
  const data = asnBytes(bytes, node);
  if (!data.length) return '';
  const parts: number[] = [Math.floor(data[0] / 40), data[0] % 40];
  let value = 0;
  for (let index = 1; index < data.length; index += 1) {
    value = (value << 7) | (data[index] & 0x7f);
    if (!(data[index] & 0x80)) {
      parts.push(value);
      value = 0;
    }
  }
  return parts.join('.');
}

const NAME_PARTS: Record<string, string> = { '2.5.4.3': 'CN', '2.5.4.6': 'C', '2.5.4.7': 'L', '2.5.4.8': 'ST', '2.5.4.10': 'O', '2.5.4.11': 'OU', '1.2.840.113549.1.9.1': 'emailAddress' };

function readName(bytes: Uint8Array, node: Asn1 | undefined): string {
  if (!node) return 'unknown';
  const parts: string[] = [];
  for (const set of node.children) {
    for (const entry of set.children) {
      if (entry.children.length < 2) continue;
      const key = NAME_PARTS[asnOid(bytes, entry.children[0])];
      if (!key) continue;
      parts.push(key + '=' + asnText(bytes, entry.children[1]));
    }
  }
  return parts.join(', ') || 'unknown';
}

function readTime(bytes: Uint8Array, node: Asn1): Date {
  const value = asnText(bytes, node);
  const match = /^(\d{2}|\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/.exec(value);
  if (!match) throw new Error('The certificate contains an unreadable date.');
  const year = match[1].length === 2 ? (Number(match[1]) < 50 ? 2000 : 1900) + Number(match[1]) : Number(match[1]);
  return new Date(Date.UTC(year, Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5]), Number(match[6])));
}

const SIGNATURE_ALGORITHMS: Record<string, string> = {
  '1.2.840.113549.1.1.5': 'RSA with SHA-1', '1.2.840.113549.1.1.11': 'RSA with SHA-256', '1.2.840.113549.1.1.12': 'RSA with SHA-384', '1.2.840.113549.1.1.13': 'RSA with SHA-512',
  '1.2.840.10045.4.3.2': 'ECDSA with SHA-256', '1.2.840.10045.4.3.3': 'ECDSA with SHA-384', '1.2.840.10045.4.3.4': 'ECDSA with SHA-512',
  '1.3.101.112': 'Ed25519',
};

const KEY_ALGORITHMS: Record<string, string> = { '1.2.840.113549.1.1.1': 'RSA', '1.2.840.10045.2.1': 'Elliptic curve', '1.3.101.112': 'Ed25519' };

function readExtensions(bytes: Uint8Array, tbs: Asn1): { sans: string[]; keyUsage: string } {
  const extensionsNode = tbs.children.find((child) => child.tag === 0xa3);
  if (!extensionsNode || !extensionsNode.children.length) return { sans: [], keyUsage: '' };
  const list = extensionsNode.children[0];
  const sans: string[] = [];
  let keyUsage = '';
  for (const extension of list.children) {
    if (extension.children.length < 2) continue;
    const oid = asnOid(bytes, extension.children[0]);
    const octet = extension.children[extension.children.length - 1];
    if (oid === '2.5.29.17') {
      const sequence = parseAsn1(bytes, octet.contentStart, octet.contentEnd);
      for (const name of sequence.children) {
        if (name.tag === 0x82) sans.push(asnText(bytes, name));
        else if (name.tag === 0x87) {
          const address = asnBytes(bytes, name);
          if (address.length === 4) sans.push(Array.from(address).join('.'));
          else if (address.length === 16) sans.push(Array.from({ length: 8 }, (_, index) => ((address[index * 2] << 8) | address[index * 2 + 1]).toString(16)).join(':'));
        }
      }
    } else if (oid === '2.5.29.15') {
      const bits = asnBytes(bytes, octet);
      keyUsage = bits.length > 1 ? bits[1].toString(2).padStart(8, '0') : '';
    }
  }
  return { sans, keyUsage };
}

function decodeCertificate(pem: string): { der: Uint8Array; rows: [string, string][]; sans: string[] } {
  const match = /-----BEGIN CERTIFICATE-----([\s\S]*?)-----END CERTIFICATE-----/.exec(pem);
  if (!match) throw new Error('Paste a PEM certificate including its BEGIN and END lines.');
  const base64 = match[1].replace(/\s+/g, '');
  let binary: string;
  try {
    binary = atob(base64);
  } catch {
    throw new Error('The certificate body is not valid Base64.');
  }
  const der = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) der[index] = binary.charCodeAt(index);
  const certificate = parseAsn1(der);
  if (certificate.children.length < 3) throw new Error('This does not look like an X.509 certificate.');
  const tbs = certificate.children[0];
  const fields = tbs.children;
  const signatureOid = asnOid(der, certificate.children[1].children[0]);
  const serial = asnBytes(der, fields[1]);
  const issuer = readName(der, fields[3]);
  const validity = fields[4];
  const subject = readName(der, fields[5]);
  const publicKeyOid = asnOid(der, fields[6].children[0]);
  const notBefore = readTime(der, validity.children[0]);
  const notAfter = readTime(der, validity.children[1]);
  const { sans, keyUsage } = readExtensions(der, tbs);
  const fingerprint = der;
  const rows: [string, string][] = [
    ['Subject', subject],
    ['Issuer', issuer],
    ['Valid from', notBefore.toISOString().replace('T', ' ').slice(0, 19) + ' UTC'],
    ['Valid until', notAfter.toISOString().replace('T', ' ').slice(0, 19) + ' UTC'],
    ['Status', notAfter < new Date() ? 'Expired' : notBefore > new Date() ? 'Not yet valid' : 'Currently valid'],
    ['Serial number', Array.from(serial).map((byte) => byte.toString(16).padStart(2, '0')).join(':')],
    ['Signature', SIGNATURE_ALGORITHMS[signatureOid] || signatureOid],
    ['Public key', KEY_ALGORITHMS[publicKeyOid] || publicKeyOid],
    ['Subject alternative names', sans.length ? sans.join(', ') : 'none'],
    ['Key usage bits', keyUsage || 'not specified'],
  ];
  return { der, rows, sans };
}

async function dnsLookup(domain: string, record: string, signal: AbortSignal): Promise<{ status: number; answer?: { name: string; type: number; TTL: number; data: string }[] }> {
  const url = 'https://cloudflare-dns.com/dns-query?name=' + encodeURIComponent(domain) + '&type=' + encodeURIComponent(record);
  const response = await fetch(url, { headers: { accept: 'application/dns-json' }, signal });
  if (!response.ok) throw new Error('The DNS resolver returned HTTP ' + response.status + '.');
  const data = await response.json() as {
    Status?: number;
    status?: number;
    Answer?: { name: string; type: number; TTL: number; data: string }[];
    answer?: { name: string; type: number; TTL: number; data: string }[];
  };
  return { status: data.Status ?? data.status ?? 0, answer: data.Answer ?? data.answer ?? [] };
}

export const webRunners: Record<string, (ctx: RunContext) => Promise<RunResult>> = {
  async 'sitemap-generator'(ctx) {
    const lines = s(ctx.values.input).split('\n').map((line) => line.trim()).filter(Boolean);
    if (!lines.length) throw new Error('Add at least one URL.');
    if (lines.length > 50000) throw new Error('A sitemap can contain at most 50,000 URLs. Split the list.');
    const changefreq = s(ctx.values.changefreq, 'weekly');
    const priority = Math.max(0, Math.min(1, Number(ctx.values.priority) || 0.8));
    const seen = new Set<string>();
    const urls: string[] = [];
    for (const line of lines) {
      let url: URL;
      try {
        url = new URL(line);
      } catch {
        throw new Error('"' + line + '" is not a valid absolute URL.');
      }
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only http and https URLs belong in a sitemap.');
      if (seen.has(url.toString())) continue;
      seen.add(url.toString());
      urls.push(url.toString());
    }
    const today = new Date().toISOString().slice(0, 10);
    const body = urls.map((url) => '  <url>\n    <loc>' + xmlEscape(url) + '</loc>\n    <lastmod>' + today + '</lastmod>\n    <changefreq>' + changefreq + '</changefreq>\n    <priority>' + priority.toFixed(1) + '</priority>\n  </url>').join('\n');
    const output = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + body + '\n</urlset>\n';
    return textResult(output, 'XML sitemap', 'xml', 'sitemap.xml', 'application/xml', [
      { label: 'URLs', value: String(urls.length) },
      { label: 'Duplicates removed', value: String(lines.length - urls.length) },
      { label: 'Size', value: (output.length / 1024).toFixed(1) + ' KB' },
    ], 'Upload this file to your site root and reference it in robots.txt.');
  },

  async 'robots-txt-generator'(ctx) {
    const agent = s(ctx.values.agent, '*').trim() || '*';
    const disallow = s(ctx.values.disallow).split('\n').map((line) => line.trim()).filter(Boolean);
    const sitemap = s(ctx.values.sitemap).trim();
    const allowAll = b(ctx.values.allowAll, true);
    if (sitemap) absoluteUrl(sitemap, 'sitemap URL');
    const lines = ['User-agent: ' + agent];
    if (allowAll) lines.push('Allow: /');
    if (disallow.length) lines.push('', ...disallow.map((path) => 'Disallow: ' + path));
    else if (!allowAll) lines.push('Disallow: /');
    if (sitemap) lines.push('', 'Sitemap: ' + sitemap);
    const output = lines.join('\n') + '\n';
    return textResult(output, 'robots.txt', 'text', 'robots.txt', 'text/plain', [
      { label: 'Rules', value: String(disallow.length) },
      { label: 'Sitemap', value: sitemap ? 'included' : 'not set' },
    ], 'robots.txt is a request, not an access control. Keep private areas behind authentication.');
  },

  async 'open-graph-generator'(ctx) {
    const title = s(ctx.values.title).trim();
    const description = s(ctx.values.description).trim();
    const url = absoluteUrl(s(ctx.values.url), 'canonical URL');
    if (!title) throw new Error('Enter a page title.');
    if (!description) throw new Error('Enter a description.');
    const image = s(ctx.values.image).trim() ? absoluteUrl(s(ctx.values.image), 'image URL') : '';
    const type = s(ctx.values.type, 'website');
    const twitter = s(ctx.values.twitter).trim().replace(/^@/, '');
    const lines = [
      '<meta property="og:type" content="' + attribute(type) + '" />',
      '<meta property="og:title" content="' + attribute(title) + '" />',
      '<meta property="og:description" content="' + attribute(description) + '" />',
      '<meta property="og:url" content="' + attribute(url) + '" />',
    ];
    if (image) lines.push('<meta property="og:image" content="' + attribute(image) + '" />', '<meta property="og:image:alt" content="' + attribute(title) + '" />');
    lines.push('<meta name="twitter:card" content="' + (image ? 'summary_large_image' : 'summary') + '" />', '<meta name="twitter:title" content="' + attribute(title) + '" />', '<meta name="twitter:description" content="' + attribute(description) + '" />');
    if (image) lines.push('<meta name="twitter:image" content="' + attribute(image) + '" />');
    if (twitter) lines.push('<meta name="twitter:site" content="@' + attribute(twitter) + '" />');
    return textResult(lines.join('\n') + '\n', 'Social meta tags', 'html', 'hatemypdf-social-tags.html', 'text/html', [
      { label: 'Title length', value: String(title.length) + ' characters' },
      { label: 'Description length', value: String(description.length) + ' characters' },
      { label: 'Image', value: image ? 'included' : 'missing' },
    ], title.length > 60 || description.length > 160 ? 'Titles above 60 characters or descriptions above 160 may be truncated in some feeds.' : undefined);
  },

  async 'meta-tag-analyzer'(ctx) {
    const input = s(ctx.values.input);
    if (!input.trim()) throw new Error('Paste HTML source first.');
    const doc = new DOMParser().parseFromString(input, 'text/html');
    const getMeta = (selector: string): string => doc.querySelector(selector)?.getAttribute('content')?.trim() || '';
    const title = doc.querySelector('title')?.textContent?.trim() || '';
    const description = getMeta('meta[name="description"]');
    const robots = getMeta('meta[name="robots"]');
    const canonical = doc.querySelector('link[rel="canonical"]')?.getAttribute('href')?.trim() || '';
    const viewport = getMeta('meta[name="viewport"]');
    const ogTitle = getMeta('meta[property="og:title"]');
    const ogImage = getMeta('meta[property="og:image"]');
    const twitterCard = getMeta('meta[name="twitter:card"]');
    const html = doc.documentElement;
    const h1s = doc.querySelectorAll('h1').length;
    const images = Array.from(doc.querySelectorAll('img'));
    const missingAlt = images.filter((image) => !image.getAttribute('alt')?.trim()).length;
    const text = (doc.body?.textContent || '').replace(/\s+/g, ' ').trim();
    const words = text ? text.split(' ').length : 0;
    const checks: [string, string, string][] = [
      ['Title', title || 'missing', title.length >= 30 && title.length <= 60 ? 'Good' : 'Review'],
      ['Title length', String(title.length) + ' characters', title.length >= 30 && title.length <= 60 ? 'Good' : 'Review'],
      ['Description', description || 'missing', description.length >= 50 && description.length <= 160 ? 'Good' : 'Review'],
      ['Description length', String(description.length) + ' characters', description.length >= 50 && description.length <= 160 ? 'Good' : 'Review'],
      ['Canonical URL', canonical || 'missing', canonical ? 'Good' : 'Review'],
      ['Robots', robots || 'not set (index, follow)', robots.includes('noindex') ? 'Blocked' : 'Good'],
      ['Viewport', viewport || 'missing', viewport ? 'Good' : 'Review'],
      ['Language', html.getAttribute('lang') || 'missing', html.getAttribute('lang') ? 'Good' : 'Review'],
      ['H1 headings', String(h1s), h1s === 1 ? 'Good' : 'Review'],
      ['Open Graph title', ogTitle || 'missing', ogTitle ? 'Good' : 'Review'],
      ['Open Graph image', ogImage || 'missing', ogImage ? 'Good' : 'Review'],
      ['Twitter card', twitterCard || 'missing', twitterCard ? 'Good' : 'Review'],
      ['Images without alt', String(missingAlt) + ' of ' + images.length, missingAlt === 0 ? 'Good' : 'Review'],
      ['Word count', words.toLocaleString(), words >= 300 ? 'Good' : 'Review'],
    ];
    return table(checks, ['Check', 'Value', 'Status'], 'Metadata report', [
      { label: 'Checks', value: String(checks.length) },
      { label: 'Needs review', value: String(checks.filter((check) => check[2] !== 'Good').length) },
      { label: 'Words', value: words.toLocaleString() },
    ], 'This reads the markup you paste. It does not fetch the live page or measure rankings.', 'hatemypdf-meta-report.csv');
  },

  async 'dns-lookup'(ctx) {
    const raw = s(ctx.values.domain).trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (!raw) throw new Error('Enter a domain name.');
    if (!/^[a-z0-9.-]+$/i.test(raw)) throw new Error('That domain contains characters that DNS does not allow.');
    const record = s(ctx.values.record, 'A');
    ctx.progress('Querying ' + record + ' records for ' + raw);
    let result: Awaited<ReturnType<typeof dnsLookup>>;
    try {
      result = await dnsLookup(raw, record, ctx.signal);
    } catch (error) {
      if ((error as Error).name === 'AbortError') throw error;
      throw new Error('The DNS lookup could not reach the resolver. Check your connection and try again.');
    }
    if (result.status !== 0) throw new Error('The resolver returned status ' + result.status + ' for that query.');
    const answers = result.answer || [];
    if (!answers.length) throw new Error('No ' + record + ' records were returned for ' + raw + '.');
    const typeName: Record<number, string> = { 1: 'A', 2: 'NS', 5: 'CNAME', 6: 'SOA', 12: 'PTR', 15: 'MX', 16: 'TXT', 28: 'AAAA', 33: 'SRV', 257: 'CAA' };
    const rows = answers.map((answer) => [answer.name, typeName[answer.type] || String(answer.type), String(answer.TTL) + ' s', answer.data]);
    return table(rows, ['Name', 'Type', 'TTL', 'Data'], record + ' records', [
      { label: 'Domain', value: raw },
      { label: 'Records', value: String(rows.length) },
    ], 'Resolved over DNS over HTTPS. Your network resolver may return different records.', 'hatemypdf-dns.csv');
  },

  async 'whois-lookup'(ctx) {
    const raw = s(ctx.values.domain).trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '').toLowerCase();
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(raw)) throw new Error('Enter a domain such as example.com.');
    ctx.progress('Looking up registration data for ' + raw);
    let data: Record<string, unknown>;
    try {
      const response = await fetch('https://rdap.org/domain/' + encodeURIComponent(raw), { headers: { accept: 'application/rdap+json' }, signal: ctx.signal });
      if (response.status === 404) throw new Error('No registration record was found for ' + raw + '.');
      if (!response.ok) throw new Error('The lookup service returned HTTP ' + response.status + '.');
      data = await response.json() as Record<string, unknown>;
    } catch (error) {
      if ((error as Error).name === 'AbortError') throw error;
      throw new Error((error as Error).message || 'The domain lookup failed. Try again in a moment.');
    }
    const events = Array.isArray(data.events) ? data.events as { eventAction?: string; eventDate?: string }[] : [];
    const eventDate = (action: string): string => {
      const event = events.find((entry) => entry.eventAction === action);
      return event?.eventDate ? new Date(event.eventDate).toISOString().slice(0, 10) : 'not published';
    };
    const entities = Array.isArray(data.entities) ? data.entities as { roles?: string[]; vcardArray?: unknown[] }[] : [];
    const registrar = entities.find((entity) => entity.roles?.includes('registrar'));
    let registrarName = 'not published';
    if (registrar && Array.isArray(registrar.vcardArray) && Array.isArray(registrar.vcardArray[1])) {
      const card = registrar.vcardArray[1] as unknown[];
      const fn = card.find((entry) => Array.isArray(entry) && entry[0] === 'fn');
      if (Array.isArray(fn) && fn[3]) registrarName = String(fn[3]);
    }
    const nameservers = Array.isArray(data.nameservers) ? (data.nameservers as { ldhName?: string }[]).map((server) => server.ldhName || '').filter(Boolean) : [];
    const status = Array.isArray(data.status) ? (data.status as string[]).join(', ') : 'not published';
    return table([
      ['Domain', String(data.ldhName || raw)],
      ['Registrar', registrarName],
      ['Registered', eventDate('registration')],
      ['Expires', eventDate('expiration')],
      ['Last changed', eventDate('last changed')],
      ['Status', status],
      ['Nameservers', nameservers.length ? nameservers.join(', ') : 'not published'],
    ], ['Field', 'Value'], 'Registration data', [{ label: 'Domain', value: raw }], 'Registration data comes from the public RDAP service. Some registries redact contact details.', 'hatemypdf-domain.csv');
  },

  async 'ssl-certificate-decoder'(ctx) {
    ctx.progress('Reading certificate');
    const { der, rows, sans } = decodeCertificate(s(ctx.values.input));
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', der as unknown as BufferSource));
    const fingerprint = Array.from(hash).map((byte) => byte.toString(16).padStart(2, '0').toUpperCase()).join(':');
    return table([...rows, ['SHA-256 fingerprint', fingerprint]], ['Field', 'Value'], 'Certificate details', [
      { label: 'Names', value: String(sans.length) },
      { label: 'Fingerprint', value: fingerprint.slice(0, 23) + '...' },
    ], 'Decoding does not verify the certificate chain or trust. Use your browser or a trusted verifier for that.', 'hatemypdf-certificate.csv');
  },

  async 'url-parser'(ctx) {
    const input = s(ctx.values.input).trim();
    let url: URL;
    try {
      url = new URL(input);
    } catch {
      throw new Error('Enter a full URL with a protocol, such as https://example.com/page.');
    }
    const rows: (string | number)[][] = [
      ['Protocol', url.protocol.replace(':', '')],
      ['Host', url.host],
      ['Hostname', url.hostname],
      ['Port', url.port || 'default'],
      ['Path', url.pathname],
      ['Query string', url.search || 'none'],
      ['Fragment', url.hash ? url.hash.slice(1) : 'none'],
      ['Origin', url.origin],
      ['Username', url.username || 'none'],
    ];
    const params = Array.from(url.searchParams.entries());
    params.forEach(([key, value], index) => rows.push(['Parameter ' + (index + 1), key + ' = ' + value]));
    return table(rows, ['Part', 'Value'], 'URL breakdown', [
      { label: 'Parameters', value: String(params.length) },
      { label: 'Host', value: url.host },
    ], params.length ? 'Repeated keys are listed separately in the order they appear.' : undefined, 'hatemypdf-url.csv');
  },

  async 'utm-builder'(ctx) {
    const base = absoluteUrl(s(ctx.values.url), 'destination URL');
    const source = s(ctx.values.source).trim();
    const medium = s(ctx.values.medium).trim();
    const campaign = s(ctx.values.campaign).trim();
    if (!source || !medium || !campaign) throw new Error('Source, medium and campaign are required for useful attribution.');
    const url = new URL(base);
    const params: [string, string][] = [['utm_source', source], ['utm_medium', medium], ['utm_campaign', campaign]];
    const term = s(ctx.values.term).trim();
    const content = s(ctx.values.content).trim();
    if (term) params.push(['utm_term', term]);
    if (content) params.push(['utm_content', content]);
    for (const [key, value] of params) url.searchParams.set(key, value);
    return textResult(url.toString(), 'Campaign URL', 'text', 'hatemypdf-campaign-url.txt', 'text/plain', [
      { label: 'Parameters', value: String(params.length) },
      { label: 'Source', value: source },
      { label: 'Medium', value: medium },
    ], 'Keep casing consistent across campaigns so analytics groups them together.');
  },
};

Object.assign(webRunners, seoPresetRunners);
