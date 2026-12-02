---
title: "Image Compression Explained: JPEG, PNG, WebP and AVIF"
description: "How lossy and lossless image compression actually work, which format suits which image, and why re-encoding in a browser can sometimes make a file bigger."
publishDate: 2026-08-01
tags: ["developer", "media", "troubleshooting"]
draft: false
relatedTools: ["image-compressor", "webp-to-png", "png-to-jpg", "resize-image"]
---

Images are often the largest part of a page. They are also where compression advice goes wrong most often, because "smaller file" and "same image" are not the same promise.

A useful way to think about it: every format makes a different trade. JPEG throws away detail the eye may not notice. PNG keeps every pixel and compresses the pattern. WebP and AVIF offer both modes in newer containers. None of them is universally best.

## Start with the raw numbers

A bitmap is a grid of pixels. At 8 bits per channel, an RGB pixel takes 3 bytes. A 4K frame at 3840 x 2160 contains 8,294,400 pixels, so its raw RGB data is:

`3840 x 2160 x 3 = 24,883,200 bytes`

That is about 23.7 MiB, or 24.9 MB in decimal units. Adding an alpha channel makes each pixel 4 bytes and raises the total to roughly 31.6 MiB.

These numbers describe memory and uncompressed data, not the file you download. Compression can reduce them dramatically, and decoding brings the pixels back into memory at roughly this size.

## Lossless compression

Lossless compression preserves the exact pixel values. Decompressing produces the same data that went in.

PNG is the common lossless web format. It applies a predictor filter to each scanline, then compresses the filtered bytes with DEFLATE. The filter stores differences between neighbouring pixels instead of absolute values, which tends to create more repetition for the compressor to exploit.

- **Sub** predicts from the pixel to the left.
- **Up** predicts from the pixel above.
- **Average** uses the average of left and above.
- **Paeth** chooses a predictor based on left, above and upper-left.

PNG's compression is strongest on screenshots, diagrams, icons and images with flat colour. On a photograph, it can still be large because photographic detail is close to random at the pixel level.

GIF is also lossless in a narrow sense, but its 256-colour palette means converting a photograph to GIF is lossy before compression even starts. Do not treat "GIF is lossless" as "a GIF looks like the original photo".

Lossless WebP uses a different set of transforms and often produces smaller files than PNG. The output is still exact, assuming the encoder is configured for lossless mode. A "WebP" file can be either lossy or lossless, so the extension alone does not tell you which.

## Lossy compression

Lossy compression discards information. The aim is to discard what viewers are least likely to notice, not to preserve every pixel.

### JPEG

JPEG converts RGB into a luminance channel and two chroma channels (YCbCr). Human vision is more sensitive to brightness detail than to fine colour detail, so the chroma channels can be subsampled. In 4:2:0, colour resolution is halved horizontally and vertically. The colour data is reduced to a quarter of its original sample count, not the whole image to a quarter of its size.

The image is then split into 8 x 8 blocks. A discrete cosine transform turns each block into frequency coefficients. A quality setting controls quantisation: high-frequency coefficients are divided more aggressively and often become zero. Entropy coding then packs the remaining values.

The visible result is usually good at moderate quality. At low quality, you get blocking around edges and smearing in smooth gradients. Repeatedly opening and re-saving a JPEG compounds those losses because each save quantises the already damaged image again.

### WebP

WebP grew out of the VP8 video codec. Lossy WebP uses block prediction and transforms similar in spirit to a video intra-frame. Lossless WebP uses spatial prediction and colour transforms. Both modes support an alpha channel.

Google's own comparisons have reported lossy WebP files around 25 to 34 percent smaller than JPEG at similar quality, and lossless WebP around a quarter smaller than PNG. Those figures come from specific test sets. Your image, encoder and quality setting can produce a different result, and a poorly tuned WebP can look worse than a good JPEG.

### AVIF

AVIF stores AV1 intra-frame data in an image container. AV1 has strong intra prediction, which helps at low bitrates, and the format supports high bit depth, wide colour gamuts and HDR.

AVIF is often smaller than JPEG and WebP at comparable quality, but "50 percent smaller" is a marketing summary, not a guarantee. Encoding is slower, and support in older software is weaker. For a website, serving AVIF with a WebP or JPEG fallback is a reasonable compromise.

## Which format for which image

- **Photographs:** JPEG, WebP or AVIF. Start with WebP or AVIF if your audience supports them, and keep a JPEG fallback.
- **Screenshots and text:** PNG or lossless WebP. Text edges punish lossy compression.
- **Logos and icons:** SVG when the artwork is genuinely vector. Otherwise PNG or lossless WebP at the size you need.
- **Transparency:** PNG, WebP or AVIF. JPEG has no alpha channel.
- **Short animation:** animated WebP or a video file. Animated GIF is limited to 256 colours and is usually much larger.

The biggest win is often not the codec. It is sending the right dimensions. A 4000-pixel photo displayed in a 400-pixel card wastes bandwidth no matter how well it is compressed.

## Metadata, thumbnails and privacy

Cameras and phones write EXIF metadata: capture time, exposure, lens, sometimes GPS coordinates. Some files also contain an embedded preview thumbnail.

Removing metadata can save space and avoid leaking location data. The saving is usually modest, often tens of kilobytes, though a large embedded thumbnail can add more. Do not expect a photograph to shrink dramatically because its EXIF block was removed.

A canvas-based re-encode usually drops metadata because the canvas contains pixels, not the original container's tags. That is convenient, but it also means you cannot strip metadata and keep the original compressed stream. The image is decoded and encoded again.

## Why re-encoding can make a file larger

Three things can go wrong:

1. The source was already efficiently compressed, and the new encoder is worse or the quality is set too high.
2. A transparent PNG is converted to JPEG, which forces a background colour and may produce a larger file with artifacts around edges.
3. The image is upscaled before encoding. More pixels almost always means more bytes.

A compressor should show the before and after size and let you keep the original if the result is worse. A progress animation is not a measurement.

## How the browser compressor works

HateMyPDF's [Image Compressor](/tools/image-compressor) reads the file with the browser file picker, decodes it into a canvas, optionally resizes it, and re-encodes it as JPEG, PNG or WebP at the quality you choose. The file never goes to a server.

The trade-offs are visible:

- Resizing changes dimensions and may soften detail.
- Re-encoding can remove metadata.
- A high-quality setting can produce a larger file than the source.
- Large images are limited by available browser memory, not only by the file size cap.

Related tools: [Resize Image](/tools/resize-image), [PNG to WebP](/tools/png-to-webp), [WebP to PNG](/tools/webp-to-png) and [Remove EXIF Data](/tools/remove-exif-data).

## A short practical checklist

- Resize before compressing. Match the largest size the image is actually displayed at.
- Compare a zoomed crop, not only the thumbnail.
- Keep the original until you have checked the result.
- Use lossless formats for text and UI, lossy formats for photographs.
- Do not re-save the same JPEG repeatedly as an editing workflow.
- Serve modern formats with fallbacks rather than assuming every browser supports the newest codec.

Compression is a budget: pixels, quality and bytes. Spend it deliberately.
