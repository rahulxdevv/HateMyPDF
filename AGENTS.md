# AGENTS.md — HateMyPDF

Instructions for autonomous coding agents (GitHub Copilot coding agent, Gemini CLI, Reticle, and others) working in this repository.

## Project Overview

HateMyPDF is an Astro-based platform offering 800+ fast, browser-based file tools (PDF editing, format conversion, developer utilities, text tools). Client-side processing is the core product differentiator: files are manipulated locally in browser memory using browser APIs, `pdf-lib` and other client-side libraries. No files are uploaded to any server.

SEO, Core Web Vitals, accessibility, and strict privacy are treated as first-class requirements.

## Dev Environment Setup

- **Package Manager**: npm
- **Install Dependencies**: `npm install`
- **Start Local Dev Server**: `npm run dev`
- **Build for Production**: `npm run build`
- **Preview Production Build**: `npm run preview`

## Build & Verification Instructions

- Always run the production build before finishing: `npm run build`
- Verify the build generates static HTML pages for every tool and category in `dist/` (800+ tool routes).
- Inspect tool routes (`/tools/[slug]`) and catalog routes (`/tools`, `/pdf`, `/convert`, `/dev`, `/security`, `/text`, `/seo`, `/math`, `/media`, `/daily`) plus `/resources` and the machine-readable files to confirm zero rendering errors or client script breakages.
- Never open a PR or commit changes with known build errors.

## Design & UI System Conventions

- **Direction**: Quiet, editorial, premium. Fewer boxes, generous spacing, left-aligned section headers, hairline borders and restrained green accents. Avoid decorative arrows, dashed outlines as ornament, cramped uppercase labels and busy badge walls.
- **Color Palette**: strictly black, green and white:
  - Backgrounds: `#0E0F10` (page and footer), `#111214` (card), `#151619` (card hover)
  - Borders: `border-white/[0.06]` to `border-white/[0.10]`; use solid hairlines, not dashed borders, except a file dropzone that is meant to look interactive
  - Accent: `#22c55e` primary, `#4ade80` hover, `#06130a` text on green buttons
  - Domain: `https://pdf.rahulxdevv.com` (brand text is always HateMyPDF, never a domain)
  - Text: `#ffffff` headings, `#E5E5E5` body, `#a3a3a3` and `#737373` secondary, `neutral-400/500/600` for metadata
  - **No multi-colored accents**: never introduce amber, blue, red, purple or orange unless strictly required for syntax highlighting.
- **Typography**: self-hosted Geist variable sans and Geist Mono (`@fontsource-variable/geist`, `@fontsource-variable/geist-mono`). Body tracking is slightly tight (`-0.011em`); display headings use `tracking-[-0.035em]` to `tracking-[-0.045em]`. Use sentence-case labels with `font-medium`. Do not use uppercase, tracked-out eyebrow labels, status dots before headings, or numbered-step UI. Do not set whole paragraphs or legal copy in mono.
- **Icons & Symbols**:
  - **No emojis**: never use emojis in UI or copy.
  - **No unicode symbols**: do not use raw characters such as `→`, `↓`, `✓` or `✕`.
  - **Lucide only**: use `lucide-astro` with `stroke-width` between 1.75 and 1.9, at 14–18px in most UI.
  - **No decorative arrows**: do not add diagonal or right-pointing arrows to cards, CTAs or process steps. A chevron inside a real dropdown or mobile disclosure is acceptable because it communicates state.
- **Surfaces & Controls**:
  - Cards: `rounded-xl border border-white/[0.07] bg-[#111214]`; hover changes border contrast only. No lift, scale, glow, grain, gradients or shadows. No card inside a card. Tool cards use a title, description and one small category icon, with no icon box or metadata tag.
  - Primary action: `rounded-lg bg-[#22c55e] px-4 text-[12.5px] font-semibold text-[#06130a]`; hover `#4ade80`. Square with slightly curved corners, never a pill and never a glow.
  - Secondary action: `rounded-lg border border-white/[0.10] bg-white/[0.025]`.
  - Inputs/selects: `rounded-lg` or `rounded-xl` with `border-white/[0.10]`; focus shifts the border toward green, never a bright outline.
- **Layout**: page containers cap around `1080–1180px` with `px-5 md:px-8 lg:px-10`; section padding `py-20 md:py-24`. Keep left-aligned section headers and a single vertical rhythm. Footer uses the page background `#0E0F10` with no top divider, and holds brand, category links, company links and a short local-first line. Do not add a report-bug button.
- **Pipeline Tool UX**:
  - Present file tools as a flat sequence without numbered steps, an outer card, or a "File tool" / "Runs locally" header: minimal dropzone with computer file picker (`for="file-uploader-input"`), compact options, then an explicit result with before/after metrics and a download action. Never auto-download without confirmation.
  - The `/tools` catalog loads more tools automatically on scroll with an `IntersectionObserver` sentinel. Do not reintroduce a "Show more" button.

## Project Structure

- `src/pages/` — Astro pages, hubs (`/tools`, `/pdf`, `/convert`, `/dev`, `/security`, `/text`, `/seo`, `/math`, `/media`, `/daily`), `/resources`, and routes (`/sitemap.xml`, `/robots.txt`, `/llms.txt`, `/rss.xml`)
- `src/data/tools/` — Tool specs, including hand-written extras and generated categories
- `src/scripts/tools/impl/` — Client-side runners; `registry.ts` merges category maps and `extra.ts`
- `src/pages/tools/[slug].astro` — Universal client-side execution engine for every tool in `src/data/tools`
- `src/components/` — Shared UI (`Header.astro`, `Footer.astro`, `ToolCard.astro`, `CategoryHub.astro`, `CategoryIcon.astro`, `PostCard.astro`)
- `src/layouts/Layout.astro` — Main page shell with SEO, JSON-LD, and OpenGraph metadata
- `src/content/blog/` — Content collection markdown guides and technical articles
- `src/styles/globals.css` — Tailwind CSS v4 design tokens and base styles

## Core Conventions the Agent Must Follow

- **Client-Side First**: Never introduce server round-trips for operations that can run in-browser. All processing must happen in local browser memory.
- **Brand Consistency**: The brand name is **HateMyPDF** (never append `.com` in display titles, logos, or UI text).
- **Search Layout**: On the `/tools` page, search results must display in a unified responsive grid side-by-side (`grid gap-3 sm:grid-cols-2 xl:grid-cols-3`), not stacked vertically in disjointed category sections.
- **Performance**: Keep initial bundle sizes light. Dynamic import heavy libraries (`pdf-lib`, `heic2any`, etc.) only when requested.
- **Counts**: Use `totalTools` and `counts` from `src/data/tools/index` instead of hardcoding 206, 818 or category totals.
- **Routing**: Every category id in `src/lib/tools/types.ts` needs a matching hub page and category entry. Never ship a link to a category that does not exist.