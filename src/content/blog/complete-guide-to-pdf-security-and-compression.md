---
title: "PDF Security and Size Reduction Without the Hype"
description: "A practical guide to PDF objects, encryption, font duplication, incremental saves and what a browser-based compressor can actually do."
publishDate: 2026-08-01
tags: ["pdf", "privacy", "developer"]
draft: false
relatedTools: ["compress-pdf", "merge-pdf", "protect-pdf", "unlock-pdf", "flatten-pdf"]
---

A PDF looks like a finished page. Underneath, it is a small database: numbered objects, compressed streams, a cross-reference table and a trailer that points to the catalog. Most size and security problems come from that internal structure, not from the visible text.

This guide explains the parts that matter in practice. It also separates what a browser tool can do from the claims that online converters tend to repeat.

## What is inside a PDF

A valid PDF usually contains:

- **A header**, such as `%PDF-1.7`, which names the format version.
- **Indirect objects**, addressed by object number and generation number, such as `12 0 R`. Objects can be dictionaries, arrays, strings, names, numbers, streams or null.
- **A page tree**, which tells the reader which pages exist and in what order.
- **Content streams**, the drawing instructions for text, lines and images.
- **Resource dictionaries**, which hold fonts, images, colour spaces and related assets.
- **A cross-reference table or stream**, mapping object numbers to byte offsets.
- **A trailer**, which points to the catalog and the cross-reference data.

A linearized PDF may reorder some of this so the first page can render before the rest arrives. That is an optimisation, not a different file format.

None of this makes a PDF inherently secure. A PDF is a container, and the viewer decides how much of the container to trust. JavaScript actions, embedded files and external links are all worth inspecting before you open a document from an unknown source.

## Why PDFs get larger

### 1. Fonts are embedded, and subsets are not automatically shared

A PDF embeds font data so the page renders the same on a machine that does not have the font installed. Most generators embed a subset: only the glyphs used by that document.

When several PDFs are combined, each source may bring its own subset of the same typeface. A simple merge copies pages and their resources. It does not usually merge two font programs into one or rewrite glyph tables. The output can therefore contain several subsets of Inter, Arial or a corporate font.

That is why "merge" is not the same as "optimise". A merge preserves pages; it does not promise font deduplication. A tool that claims automatic font merging should be able to explain which font tables it rewrote and what happened when two subsets disagreed. Most browser merges do not do that.

### 2. Images are often the largest objects

A scanned page stored at 600 DPI can dwarf every other object in the file. The same is true of a high-resolution photograph placed into a report.

The raw size of an RGB bitmap is:

`width x height x 3 bytes`

For a 3840 x 2160 image, that is 24,883,200 bytes before any header or compression, about 23.7 MiB. A JPEG or a compressed image stream is much smaller, but the decoded pixels still have to fit in memory while the page is processed.

PDF supports several image encodings. JPEG data can be stored directly with `DCTDecode`. Flate compression is better for screenshots, diagrams and text. A converter that decodes a JPEG and then re-compresses it with Flate can make a photographic page much larger. A converter that rasterises an entire vector page at high DPI can do the same.

### 3. Incremental saves leave old objects behind

PDF allows an editor to append changes instead of rewriting the whole file. The new cross-reference data points to the new objects; older objects may remain in the file, unreferenced.

Delete five pages and save incrementally, and the deleted page objects, images and fonts may still be present. Repeated edit sessions can grow a file even when the visible document gets shorter. A full rewrite can drop unreferenced objects, but it also has to preserve everything the pages still use.

### 4. Forms and annotations add a second layer

A fillable form is not only page content. It also has an interactive form dictionary, field objects and appearance streams. Flattening merges the visible field appearances into the page and removes the interactive fields. That can reduce overhead and stop casual editing, but it is not a cryptographic seal. Anyone with a PDF editor can still change the resulting page content.

## What encryption does, and what it does not

PDF password protection is usually described with two passwords:

- **The user password** (also called the open password) is required to decrypt and open the document.
- **The owner password** controls permissions such as printing, copying and editing.

The distinction matters. With many PDFs, the owner password is not a second encryption key that protects the content independently. Permissions are enforced by the viewer. A tool that ignores those flags may still be able to extract content once the file is open. Do not treat "copying is blocked" as equivalent to "the text cannot be recovered".

Modern PDF encryption can use AES-256. Older files may use RC4 or AES-128, and some are simply not encrypted at all. The PDF 2.0 standard defines a newer security handler; older readers may not support every revision. Compatibility is a real trade-off, not a detail you can ignore.

HateMyPDF's [Protect PDF](/tools/protect-pdf) tool uses AES-256 encryption in the browser. It asks for a password of at least eight characters and writes a new file. There is no recovery key and no server copy. If you lose the password, the file is gone.

The [Unlock PDF](/tools/unlock-pdf) tool is for documents you can already open or whose password you know. It does not guess passwords, and it cannot recover a forgotten one.

## A local compressor is not magic

HateMyPDF's [Compress PDF](/tools/compress-pdf) offers three behaviours:

- **Light** rewrites the document and strips common metadata. It will not shrink an already efficient file, and the result may even be slightly larger.
- **Balanced** also flattens form fields. This can help forms, but it changes the document: fields stop being fillable.
- **Strong** renders each page to an image and rebuilds the PDF. This can shrink image-heavy scans, but it removes selectable text and usually softens fine detail. A text-only PDF can get larger.

The tool reports the before and after size instead of promising a fixed percentage. It does not merge font subsets across documents. If the output is larger, the result screen says so.

That honesty is more useful than a progress bar that always ends at "90% smaller".

## What "processed in your browser" means

A local tool reads the file through the browser's file picker, processes it in the tab and creates a download from the same tab. The document is not sent to a HateMyPDF server for processing.

The page itself still loads over the network. Fonts, scripts, analytics and any other page assets are normal web requests. The claim is about the file, not about the whole browsing session.

A few limits follow from that design:

- Processing time depends on the device, the file and the selected settings.
- Available memory can matter more than the file size.
- A reload needs a connection; the site does not promise full offline operation.
- The IP, DNS, WHOIS and speed-test tools contact public services directly. They send a query, not a file.

## A short checklist before you compress or secure a PDF

1. Keep the original until you have checked the output.
2. Open the result and confirm that the pages, links and form fields still work.
3. For a scan, compare a zoomed section before and after strong compression. Text edges are where damage shows first.
4. For encryption, store the password somewhere you can actually recover it.
5. Do not assume that flattened means tamper-proof.

The useful question is not "which tool makes a PDF tiny?" It is "which change is acceptable for this document?" A local tool can make that trade-off visible without taking a copy of the file first.
