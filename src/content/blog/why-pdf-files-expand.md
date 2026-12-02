---
title: "Why PDFs Grow When You Merge or Convert Them"
description: "Font subsets, image encodings, incremental saves and rasterisation traps: the technical reasons a small PDF becomes a large one, and what actually helps."
publishDate: 2026-07-28
tags: ["pdf", "troubleshooting", "privacy"]
draft: false
relatedTools: ["compress-pdf", "merge-pdf", "pdf-to-images", "pdf-inspector"]
---

Merging two 1 MB PDFs and getting a 15 MB file back feels arbitrary. Converting a two-paragraph document to PDF and watching the size jump tenfold feels worse.

The growth is not random. It comes from how PDF stores fonts, images and revisions. Once you know where the bytes go, the fixes stop looking like guesswork.

## Text is almost never the problem

The instruction to draw a character takes a few bytes. Even a long contract has only a few kilobytes of text operators. When a PDF grows, the extra bytes are usually in resources: embedded fonts, image streams, colour profiles, embedded files or repeated page content.

This is why "convert to PDF" often enlarges a document. The text itself is cheap; the font embedding and image handling around it are not.

## Reason 1: Each document brings its own font subset

PDF engines embed fonts so the page renders identically everywhere. To save space, they usually embed a subset: only the glyphs that appear in that document.

Suppose three reports were exported from the same design system:

- Report A uses Inter Regular for 41 glyphs.
- Report B uses Inter Regular for a different 38 glyphs.
- Report C uses Inter Regular for another 55 glyphs.

Each report carries its own font program. When you merge them, a straightforward merge copies the pages together with their resources. It does not rewrite the glyph tables to produce one combined subset. The merged file can end up with three font programs for the same typeface.

The size of that overhead depends on the font. A full TrueType program for a Latin typeface is often several hundred kilobytes. A subset for a page of body text is usually tens of kilobytes. Ten documents with overlapping subsets can add a few hundred kilobytes of redundant font data, and system fonts with large glyph coverage can add more.

Merging those subsets is possible in principle, but it is real engineering: you have to unify glyph identifiers, rewrite the encoding and the font descriptor, and check that every page still maps to the right glyphs. A merge tool that does not do this should not claim it has "deduplicated fonts".

## Reason 2: Images are re-encoded, sometimes badly

Images are usually the biggest objects in a PDF. Two failures are common.

**Lossless compression applied to photographs.** JPEG data can be stored in a PDF as-is with `DCTDecode`. If a pipeline decodes a JPEG into raw pixels and then compresses them with Flate (zlib), the result is often far larger. Flate is good at repeated byte patterns, which is why it works well for diagrams, screenshots and text. It is poor at photographic noise.

**High DPI rasterisation of vector pages.** Some converters flatten complex pages, such as slides with transparency and shadows, into a bitmap. A page area rendered at 600 DPI can easily reach tens of megabytes. The vector version may have been a few kilobytes.

A rough guide to why this hurts:

- Raw RGB bytes = width x height x 3
- A 3840 x 2160 image is 8,294,400 pixels, or 24,883,200 bytes uncompressed, about 23.7 MiB
- A page rendered at 600 DPI covers far more pixels than the same page displayed at screen size

Compressed image streams are much smaller than the raw values above, but the decoded pixels still have to exist in memory while the page is processed.

## Reason 3: Incremental saves keep old objects

PDF is designed for incremental updates. An editor can append a modified catalog, new page objects and a new cross-reference section instead of rewriting the whole file.

The old objects usually stay in the file. If you delete pages and save incrementally, the byte ranges for those pages may still be present, simply unreferenced. Repeated edits can grow a document even as its visible content shrinks.

A full rewrite can drop unreferenced objects. That is one of the more reliable ways to reduce size, and it is also the least glamorous. It rarely produces the dramatic savings of image re-encoding, but it does not damage the content.

## Reason 4: Everything that rides along

Metadata, thumbnails, embedded file attachments, unused page templates and duplicate colour profiles all add weight. A document that has passed through several tools and email systems often carries more than its author intended.

Stripping metadata is easy and safe. Stripping embedded files changes what the document contains, so it should be a choice, not a hidden default.

## What actually reduces size

In rough order of impact:

1. **Resample oversized images.** If a scan is 600 DPI and will be read on screen, 150 DPI is usually enough. This changes visible quality, so check the result.
2. **Re-encode images with an appropriate codec.** Photographs belong in JPEG; diagrams belong in a lossless or palette-based encoding.
3. **Remove what the document does not need.** Metadata and thumbnails are usually safe to drop. Embedded files are not, unless you know they are unwanted.
4. **Rewrite the file once.** A clean save removes unreferenced objects left by incremental updates.
5. **Split the document.** A 400-page catalogue is easier to send in chapters, and each part compresses better on its own.

What does not reliably work: saving the same file repeatedly through different tools that all claim to "optimise" it. Each pass may re-encode images again and lose detail without gaining much.

## How HateMyPDF handles it

The [Compress PDF](/tools/compress-pdf) tool runs in the tab with `pdf-lib`. It offers three levels:

- **Light** rewrites the document and removes common metadata. An already lean file may not shrink at all.
- **Balanced** also flattens form fields, which helps some forms but makes fields non-interactive.
- **Strong** renders each page to a canvas and rebuilds the PDF as images at your chosen DPI and JPEG quality. This is the only mode that can substantially shrink an image-heavy scan, and it removes selectable text.

The result screen reports the real before and after size. If the output is larger, it says so. There is no promise of a fixed percentage.

For the reverse direction, [PDF to Images](/tools/pdf-to-images) renders pages with the PDF.js engine, and [PDF Inspector](/tools/pdf-inspector) shows page counts, sizes and document details without uploading the file.

## A practical workflow

- Keep the original file.
- Choose the smallest change that solves the problem: metadata removal and a clean rewrite first, image resampling second, full rasterisation only if the document is a scan.
- Open the result and check a zoomed section, a table and any link or form field.
- If the file grew, stop and reconsider the mode rather than stacking more tools on top.

Size is a trade-off, not a score. A file that renders correctly at 3 MB is usually a better outcome than a 900 KB file with unreadable small print.
