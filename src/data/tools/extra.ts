import type { Tool } from '../../lib/tools/types';

type ExtraTool = Tool & { runner: string };

/**
 * Tools with hand-written runners. They live outside the generated preset
 * groups because each one needs parsing or validation that a single text
 * transform cannot express.
 */
export const extraTools: ExtraTool[] = [
  {
    slug: 'standard-deviation',
    name: 'Standard Deviation Calculator',
    category: 'math',
    desc: 'Calculate mean, variance and sample or population standard deviation from a list of numbers.',
    kind: 'text',
    action: 'Calculate deviation',
    runner: 'standard-deviation',
    fields: [
      { id: 'numbers', label: 'Numbers', type: 'textarea', rows: 6, required: true, mono: true, value: '12, 15, 18, 22, 25', help: 'Separate values with commas, spaces or new lines.' },
      { id: 'mode', label: 'Data set', type: 'select', value: 'sample', options: [
        { value: 'sample', label: 'Sample (n - 1)' },
        { value: 'population', label: 'Population (n)' },
      ] },
    ],
  },
  {
    slug: 'scientific-notation',
    name: 'Scientific Notation Converter',
    category: 'math',
    desc: 'Convert a decimal number to scientific or engineering notation and back to plain form.',
    kind: 'text',
    action: 'Convert number',
    runner: 'scientific-notation',
    fields: [
      { id: 'value', label: 'Number', type: 'text', required: true, mono: true, value: '0.00042', help: 'Accepts decimals, negative numbers and values written as 4.2e-4.' },
      { id: 'style', label: 'Notation', type: 'select', value: 'scientific', options: [
        { value: 'scientific', label: 'Scientific (a x 10^n)' },
        { value: 'engineering', label: 'Engineering (exponent in threes)' },
      ] },
    ],
  },
  {
    slug: 'fraction-to-decimal',
    name: 'Fraction to Decimal',
    category: 'math',
    desc: 'Turn a fraction into a decimal and show whether it terminates or repeats.',
    kind: 'text',
    action: 'Convert fraction',
    runner: 'fraction-to-decimal',
    fields: [
      { id: 'numerator', label: 'Numerator', type: 'number', value: 3, step: 1, half: true },
      { id: 'denominator', label: 'Denominator', type: 'number', value: 8, step: 1, half: true },
    ],
  },
  {
    slug: 'decimal-to-fraction',
    name: 'Decimal to Fraction',
    category: 'math',
    desc: 'Convert a terminating decimal into a reduced fraction with the working shown.',
    kind: 'text',
    action: 'Convert decimal',
    runner: 'decimal-to-fraction',
    fields: [
      { id: 'value', label: 'Decimal', type: 'text', required: true, mono: true, value: '0.375', help: 'Terminating decimals work best, for example 0.375 or -1.25.' },
    ],
  },
  {
    slug: 'readability-score',
    name: 'Readability Score',
    category: 'text',
    desc: 'Measure Flesch reading ease, grade level, sentence length and word count for any text.',
    kind: 'text',
    action: 'Check readability',
    runner: 'readability-score',
    fields: [
      { id: 'text', label: 'Your text', type: 'textarea', rows: 9, required: true, value: 'Clear writing takes work. Short sentences help readers follow an argument without losing the thread.' },
    ],
  },
  {
    slug: 'password-strength',
    name: 'Password Strength Checker',
    category: 'daily',
    desc: 'Estimate password entropy, guess resistance and weak patterns without sending the password anywhere.',
    kind: 'text',
    action: 'Check password',
    runner: 'password-strength',
    fields: [
      { id: 'password', label: 'Password', type: 'password', required: true, value: '', help: 'Checked in this tab. Nothing is transmitted or stored.' },
    ],
  },
  {
    slug: 'date-add',
    name: 'Date Add Calculator',
    category: 'daily',
    desc: 'Add or subtract days, weeks, months and years from a date, with an optional business-day count.',
    kind: 'text',
    action: 'Add to date',
    runner: 'date-add',
    fields: [
      { id: 'start', label: 'Start date', type: 'date', value: new Date().toISOString().slice(0, 10) },
      { id: 'days', label: 'Days', type: 'number', value: 30, step: 1, half: true },
      { id: 'weeks', label: 'Weeks', type: 'number', value: 0, step: 1, half: true },
      { id: 'months', label: 'Months', type: 'number', value: 0, step: 1, half: true },
      { id: 'years', label: 'Years', type: 'number', value: 0, step: 1, half: true },
      { id: 'business', label: 'Count only business days', type: 'checkbox', value: false, help: 'Weekends are skipped when adding the day total.' },
    ],
  },
  {
    slug: 'cron-next-runs',
    name: 'Cron Next Runs',
    category: 'dev',
    desc: 'Preview the next five times a standard five-field cron expression will run in your local time zone.',
    kind: 'text',
    action: 'Show next runs',
    runner: 'cron-next-runs',
    fields: [
      { id: 'expression', label: 'Cron expression', type: 'text', required: true, mono: true, value: '0 9 * * 1-5', help: 'Minute hour day-of-month month day-of-week. Example: 0 9 * * 1-5 runs at 09:00 on weekdays.' },
    ],
  },
  {
    slug: 'pdf-text-editor',
    name: 'PDF Text Editor',
    category: 'pdf',
    desc: 'Write replacement text on a PDF page, cover the old area and download the edited document.',
    kind: 'file',
    file: { accept: 'application/pdf', label: 'PDF document', hint: 'Choose one PDF. Processing capacity depends on your browser and device.' },
    action: 'Save edited PDF',
    runner: 'pdf-text-editor',
    fields: [
      { id: 'pages', label: 'Pages', type: 'text', value: '1', help: 'Use 1, 3-5 or leave blank to edit every page. The position is the same on each page.' },
      { id: 'text', label: 'Text to place', type: 'textarea', rows: 5, required: true, placeholder: 'Type the replacement text here.', help: 'Each new line is placed on its own line. The original text is not reflowed.' },
      { id: 'x', label: 'Left position', type: 'number', value: 72, min: 0, step: 1, half: true, suffix: ' pt' },
      { id: 'y', label: 'Top position', type: 'number', value: 120, min: 0, step: 1, half: true, suffix: ' pt' },
      { id: 'size', label: 'Font size', type: 'number', value: 16, min: 6, max: 72, step: 1, half: true, suffix: ' pt' },
      { id: 'width', label: 'Text width', type: 'number', value: 420, min: 0, step: 10, half: true, suffix: ' pt', help: 'Text wraps within this width. Set 0 for no wrapping.' },
      { id: 'color', label: 'Text colour', type: 'color', value: '#111111', half: true },
      { id: 'whiteout', label: 'Cover the original area', type: 'checkbox', value: true, help: 'Draws a white block behind the new text. Use a white page background for a clean replacement.' },
    ],
  },
  {
    slug: 'paste-to-file',
    name: 'Paste to File',
    category: 'text',
    desc: 'Paste notes, code, Markdown, HTML, JSON or CSV and download it as a clean file.',
    kind: 'text',
    action: 'Create file',
    runner: 'paste-to-file',
    fields: [
      { id: 'content', label: 'Paste content', type: 'textarea', rows: 10, required: true, mono: true, placeholder: 'Paste text, JSON, CSV or Markdown here.' },
      { id: 'filename', label: 'File name', type: 'text', value: 'pasted-notes', half: true, help: 'The extension is added from the format.' },
      { id: 'format', label: 'Format', type: 'select', value: 'txt', half: true, options: [
        { value: 'txt', label: 'Plain text (.txt)' },
        { value: 'md', label: 'Markdown (.md)' },
        { value: 'html', label: 'HTML (.html)' },
        { value: 'json', label: 'JSON (.json)' },
        { value: 'csv', label: 'CSV (.csv)' },
      ] },
      { id: 'trailing', label: 'End with a newline', type: 'checkbox', value: true },
    ],
  },
  {
    slug: 'aes-encrypt-text',
    name: 'AES Text Encryptor',
    category: 'security',
    desc: 'Encrypt a message with AES-256-GCM and a password, entirely in this tab.',
    kind: 'text',
    action: 'Encrypt text',
    fields: [
      { id: 'text', label: 'Text to encrypt', type: 'textarea', rows: 7, required: true, placeholder: 'Anything you would put in a password manager note.' },
      { id: 'password', label: 'Password', type: 'password', required: true, help: 'You will need the same password to decrypt. It is never sent anywhere.' },
    ],
  },
  {
    slug: 'aes-decrypt-text',
    name: 'AES Text Decryptor',
    category: 'security',
    desc: 'Decrypt an AES-256-GCM payload created by the encryptor, using the same password.',
    kind: 'text',
    action: 'Decrypt text',
    fields: [
      { id: 'payload', label: 'Encrypted payload', type: 'textarea', rows: 7, required: true, mono: true, placeholder: 'HMPDF1...' },
      { id: 'password', label: 'Password', type: 'password', required: true },
    ],
  },
  {
    slug: 'jwt-verify',
    name: 'JWT Signature Verifier',
    category: 'security',
    desc: 'Verify an HS256, HS384 or HS512 token signature and inspect its claims without uploading the secret.',
    kind: 'text',
    action: 'Verify token',
    fields: [
      { id: 'token', label: 'JWT', type: 'textarea', rows: 6, required: true, mono: true, placeholder: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...' },
      { id: 'secret', label: 'Signing secret', type: 'password', required: true, help: 'The shared HMAC secret, not a public key.' },
    ],
  },
  {
    slug: 'secret-key-generator',
    name: 'Secret Key Generator',
    category: 'security',
    desc: 'Generate a random AES key in hex or base64 for local encryption and development.',
    kind: 'instant',
    action: 'Generate key',
    autorun: true,
    fields: [
      { id: 'bits', label: 'Key size', type: 'select', value: '256', half: true, options: [
        { value: '128', label: '128-bit' },
        { value: '192', label: '192-bit' },
        { value: '256', label: '256-bit' },
      ] },
      { id: 'encoding', label: 'Encoding', type: 'select', value: 'hex', half: true, options: [
        { value: 'hex', label: 'Hex' },
        { value: 'base64', label: 'Base64' },
      ] },
    ],
  },
];