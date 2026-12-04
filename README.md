# HateMyPDF

Fast, privacy-first, 100% in-browser PDF manipulation, file conversion, and developer utilities.

Every tool executes locally inside your web browser using HTML5 Canvas, WebAssembly (WASM), and `pdf-lib`. Your documents, images, and data never leave your device.

<img width="1366" height="768" alt="HateMyPDF homepage" src="https://github.com/user-attachments/assets/7802c60e-3538-47aa-b747-14f002e1eb07" />

Built and maintained by [Rahul (@rahulxdevv)](https://github.com/rahulxdevv).

---

## Features

- **100% In-Browser & Private**: no uploads, no accounts, no watermarks. File contents never touch a server.
- **880+ Tools**: PDF, image and format conversion, developer and security utilities, text and data, web and SEO, math, audio and video, and daily utilities.
- **Saved Locally**: favourites and the last outputs you generated are kept in your browser (localStorage and IndexedDB), so a closed tab does not mean a lost file.
- **Clean Tool UI**: a dropzone, compact options, and an explicit result with before/after metrics and a download action.
- **Minimal Theme**: black, green and white palette with Lucide icons and the Geist typeface.
- **Fast Static Delivery**: pre-rendered with Astro for fast page loads and good Core Web Vitals.

---

## Tool Categories

| Suite | Highlights |
| :--- | :--- |
| **PDF Suite** | Compress, merge, split, protect, unlock, rotate, flatten, inspect, compare, convert |
| **Image & Format** | Resize, crop, compress, convert between JPG, PNG, WebP, AVIF, HEIC, SVG, ICO and Base64 |
| **Developer** | JSON formatter and query, text diff, base64, JWT inspector, hashes, UUID, regex, CSV Studio |
| **Security & Keys** | AES text and file encryption, password generation, PEM inspection |
| **Text & Data** | Word counter, case and slug converters, sorter, dedupe, summariser, Markdown tables |
| **Web & SEO** | Sitemap, robots.txt, Open Graph preview, meta tag analysis |
| **Math & Finance** | Percentage, matrix, binary and bitwise, random generators, loan calculators |
| **Audio & Video** | Audio conversion and trim, video compression, video to GIF |
| **Daily Utilities** | IP lookup, QR codes, colour picker, unit converter, timezone comparison |

---

## Tech Stack

- **Framework**: [Astro 7](https://astro.build/) (static site generation)
- **Styling**: [Tailwind CSS v4](https://tailwindcss.com/)
- **Icons**: [Lucide](https://lucide.dev/)
- **PDF Engine**: [`pdf-lib`](https://pdf-lib.js.org/) and [`pdfjs-dist`](https://mozilla.github.io/pdf.js/)
- **Bundler**: [Vite](https://vitejs.dev/)

---

## Getting Started

### Prerequisites

- Node.js `>=22.12.0`
- npm

### Installation

```bash
git clone https://github.com/rahulxdevv/hatemypdf.git
cd hatemypdf
npm install
```

### Development

```bash
npm run dev
```

Visit `http://localhost:4321`.

### UI Feedback Toolbar

Development runs include the [Agentation](https://www.agentation.com/) toolbar in the
bottom-right corner. Activate it, click any element, and add a note to copy structured
feedback for an AI agent. React and the toolbar load dynamically and are excluded from
production builds.

To sync annotations with an MCP-enabled agent, run `npx agentation-mcp server` and set
`PUBLIC_AGENTATION_ENDPOINT=http://localhost:4747` in your local `.env`.

### Production Build

```bash
npm run build
npm run preview
```

---

## Project Structure

```text
/
├── public/                 # Static assets (favicons, manifest)
├── src/
│   ├── components/         # Header, Footer, Hero, ToolCard, hub components
│   ├── content/blog/       # Markdown guides
│   ├── data/tools/         # Tool specs, grouped by category
│   ├── layouts/            # SEO, Open Graph and page shell
│   ├── pages/              # Routes, category hubs and /tools catalog
│   │   └── tools/
│   │       ├── [slug].astro  # Shared client-side tool runtime
│   │       └── csv-studio.astro
│   ├── scripts/            # Tool runners and browser storage helpers
│   └── styles/globals.css  # Tailwind tokens and base styles
├── astro.config.mjs
└── package.json
```

---

## Privacy Architecture

1. **Zero Uploads**: file operations use `FileReader`, `ArrayBuffer` and in-memory canvas and WebAssembly buffers.
2. **Local Storage Only**: favourites and recent outputs live in your browser and can be cleared at any time from the tools page.
3. **No Telemetry on Data**: file contents, names and outputs are never sent to a server by the tools.
4. **Network Lookups**: the IP, DNS, WHOIS and speed-test tools contact public services with a query. No file is sent.

---

## Credits

- Created and maintained by **[Rahul](https://github.com/rahulxdevv)** ([@rahulxdevv](https://github.com/rahulxdevv)).
- Built with [Astro](https://astro.build/), [Tailwind CSS](https://tailwindcss.com/), [Lucide](https://lucide.dev/), [pdf-lib](https://pdf-lib.js.org/) and [PDF.js](https://mozilla.github.io/pdf.js/).
- Geist typeface by [Vercel](https://vercel.com/font).

---

## License

Source-available for **non-commercial use only**. See [LICENSE](./LICENSE).

You may read, fork and modify the code for personal projects, learning and evaluation. You may not use it, in whole or in part, in a commercial product or service, or to sell access to it. Commercial use requires written permission from the copyright holder.