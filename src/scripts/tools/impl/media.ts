/* Audio and video utilities built on Web Audio, Canvas and MediaRecorder. */
import type { Metric, RunContext, RunResult } from '../../../lib/tools/types';
import { abortIfNeeded, formatBytes, formatClock, outputName, parseTimecode } from '../util';

const s = (value: unknown, fallback = ''): string => (value === undefined || value === null ? fallback : String(value));
const n = (value: unknown, fallback = 0): number => {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  return Number.isFinite(parsed) ? parsed : fallback;
};

function blobResult(blob: Blob, name: string, mime: string, label: string, meta: Metric[] = [], note?: string): RunResult {
  return { kind: 'file', blob, name, mime, label, meta, note };
}

function audioContext(): AudioContext {
  const Constructor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Constructor) throw new Error('This browser does not support the Web Audio API.');
  return new Constructor();
}

async function decodeAudio(file: File): Promise<AudioBuffer> {
  const context = audioContext();
  try {
    return await context.decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new Error('The browser could not decode this audio. Try MP3, WAV, OGG, M4A or a video with an AAC track.');
  } finally {
    void context.close();
  }
}

async function resample(buffer: AudioBuffer, sampleRate: number, channels: number): Promise<AudioBuffer> {
  if (buffer.sampleRate === sampleRate && buffer.numberOfChannels === channels) return buffer;
  const length = Math.max(1, Math.ceil(buffer.duration * sampleRate));
  const offline = new OfflineAudioContext(channels, length, sampleRate);
  const source = offline.createBufferSource();
  source.buffer = buffer;
  source.connect(offline.destination);
  source.start();
  return offline.startRendering();
}

function writeAscii(view: DataView, offset: number, value: string): void {
  for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index));
}

function encodeWav(buffer: AudioBuffer): Blob {
  const channels = buffer.numberOfChannels;
  const frames = buffer.length;
  const data = new Uint8Array(44 + frames * channels * 2);
  const view = new DataView(data.buffer);
  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + frames * channels * 2, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, frames * channels * 2, true);
  const channelData = Array.from({ length: channels }, (_, channel) => buffer.getChannelData(channel));
  let offset = 44;
  for (let frame = 0; frame < frames; frame += 1) {
    for (let channel = 0; channel < channels; channel += 1) {
      const sample = Math.max(-1, Math.min(1, channelData[channel][frame]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([data], { type: 'audio/wav' });
}

function applyFade(buffer: AudioBuffer, fadeSeconds: number): void {
  if (fadeSeconds <= 0) return;
  const length = Math.min(Math.floor(fadeSeconds * buffer.sampleRate), Math.floor(buffer.length / 2));
  if (length < 2) return;
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let index = 0; index < length; index += 1) {
      const gain = index / length;
      data[index] *= gain;
      data[data.length - 1 - index] *= gain;
    }
  }
}

async function trimBuffer(buffer: AudioBuffer, start: number, end: number, fade: number): Promise<AudioBuffer> {
  const duration = Math.max(0.05, Math.min(end, buffer.duration) - start);
  const offline = new OfflineAudioContext(buffer.numberOfChannels, Math.ceil(duration * buffer.sampleRate), buffer.sampleRate);
  const source = offline.createBufferSource();
  source.buffer = buffer;
  source.connect(offline.destination);
  source.start(0, start, duration);
  const rendered = await offline.startRendering();
  applyFade(rendered, fade);
  return rendered;
}

function medianCut(pixels: Uint8ClampedArray): { palette: number[][]; indices: Uint8Array; cache: Int16Array } {
  const buckets = new Map<number, { r: number; g: number; b: number; count: number }>();
  const stride = pixels.length > 120000 ? 2 : 1;
  for (let index = 0; index < pixels.length; index += 4 * stride) {
    const r = pixels[index];
    const g = pixels[index + 1];
    const b = pixels[index + 2];
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.r += r;
      bucket.g += g;
      bucket.b += b;
      bucket.count += 1;
    } else {
      buckets.set(key, { r, g, b, count: 1 });
    }
  }
  let boxes: { colors: { r: number; g: number; b: number; count: number }[] }[] = [{ colors: Array.from(buckets.values()).map((bucket) => ({ r: bucket.r / bucket.count, g: bucket.g / bucket.count, b: bucket.b / bucket.count, count: bucket.count })) }];
  while (boxes.length < 256) {
    let best = -1;
    let bestRange = 0;
    for (let index = 0; index < boxes.length; index += 1) {
      const colors = boxes[index].colors;
      if (colors.length < 2) continue;
      const ranges = [0, 1, 2].map((channel) => {
        const values = colors.map((color) => [color.r, color.g, color.b][channel]);
        return Math.max(...values) - Math.min(...values);
      });
      const range = Math.max(...ranges) * Math.sqrt(colors.reduce((total, color) => total + color.count, 0));
      if (range > bestRange) {
        bestRange = range;
        best = index;
      }
    }
    if (best < 0) break;
    const colors = boxes[best].colors;
    const ranges = [0, 1, 2].map((channel) => {
      const values = colors.map((color) => [color.r, color.g, color.b][channel]);
      return Math.max(...values) - Math.min(...values);
    });
    const channel = ranges.indexOf(Math.max(...ranges));
    colors.sort((a, b) => [a.r, a.g, a.b][channel] - [b.r, b.g, b.b][channel]);
    const total = colors.reduce((sum, color) => sum + color.count, 0);
    let running = 0;
    let split = 1;
    for (let index = 0; index < colors.length - 1; index += 1) {
      running += colors[index].count;
      if (running >= total / 2) {
        split = index + 1;
        break;
      }
    }
    const left = colors.slice(0, split);
    const right = colors.slice(split);
    boxes.splice(best, 1, { colors: left }, { colors: right });
  }
  const palette = boxes.map((box) => {
    const total = box.colors.reduce((sum, color) => sum + color.count, 0) || 1;
    return [
      Math.round(box.colors.reduce((sum, color) => sum + color.r * color.count, 0) / total),
      Math.round(box.colors.reduce((sum, color) => sum + color.g * color.count, 0) / total),
      Math.round(box.colors.reduce((sum, color) => sum + color.b * color.count, 0) / total),
    ];
  });
  const cache = new Int16Array(32768).fill(-1);
  const indices = new Uint8Array(pixels.length / 4);
  for (let index = 0, pixel = 0; index < pixels.length; index += 4, pixel += 1) {
    const key = ((pixels[index] >> 3) << 10) | ((pixels[index + 1] >> 3) << 5) | (pixels[index + 2] >> 3);
    let match = cache[key];
    if (match < 0) {
      let best = 1e12;
      for (let candidate = 0; candidate < palette.length; candidate += 1) {
        const dr = pixels[index] - palette[candidate][0];
        const dg = pixels[index + 1] - palette[candidate][1];
        const db = pixels[index + 2] - palette[candidate][2];
        const distance = dr * dr + dg * dg + db * db;
        if (distance < best) {
          best = distance;
          match = candidate;
        }
      }
      cache[key] = match;
    }
    indices[pixel] = match;
  }
  return { palette, indices, cache };
}

function lzwEncode(indices: Uint8Array): Uint8Array {
  const minCodeSize = 8;
  const clearCode = 1 << minCodeSize;
  const endCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let next = endCode + 1;
  let dictionary = new Map<string, number>();
  const output: number[] = [];
  let bitBuffer = 0;
  let bitCount = 0;
  const writeCode = (code: number): void => {
    bitBuffer |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      output.push(bitBuffer & 0xff);
      bitBuffer >>= 8;
      bitCount -= 8;
    }
  };
  writeCode(clearCode);
  let prefix = String(indices[0] ?? 0);
  for (let index = 1; index < indices.length; index += 1) {
    const char = String(indices[index]);
    const combined = prefix + ',' + char;
    if (dictionary.has(combined)) {
      prefix = combined;
      continue;
    }
    writeCode(dictionary.get(prefix) ?? Number(prefix));
    dictionary.set(combined, next);
    next += 1;
    if (next === 1 << codeSize && codeSize < 12) codeSize += 1;
    if (next >= 4096) {
      writeCode(clearCode);
      dictionary = new Map();
      codeSize = minCodeSize + 1;
      next = endCode + 1;
    }
    prefix = char;
  }
  writeCode(dictionary.get(prefix) ?? Number(prefix));
  writeCode(endCode);
  if (bitCount > 0) output.push(bitBuffer & 0xff);
  return new Uint8Array(output);
}

function encodeGif(width: number, height: number, frames: { indices: Uint8Array; palette: number[][]; delay: number }[]): Blob {
  const parts: BlobPart[] = [];
  const header = new Uint8Array(13);
  writeAscii(new DataView(header.buffer), 0, 'GIF89a');
  header[6] = width & 0xff;
  header[7] = width >> 8;
  header[8] = height & 0xff;
  header[9] = height >> 8;
  header[10] = 0x70;
  header[11] = 0;
  header[12] = 0;
  parts.push(header);
  parts.push(new Uint8Array([0x21, 0xff, 0x0b, ...Array.from(new TextEncoder().encode('NETSCAPE2.0')), 0x03, 0x01, 0x00, 0x00, 0x00]));
  for (const frame of frames) {
    const delay = Math.max(2, Math.round(frame.delay / 10));
    parts.push(new Uint8Array([0x21, 0xf9, 0x04, 0x04, delay & 0xff, delay >> 8, 0x00, 0x00]));
    const descriptor = new Uint8Array(10);
    descriptor[0] = 0x2c;
    descriptor[5] = width & 0xff;
    descriptor[6] = width >> 8;
    descriptor[7] = height & 0xff;
    descriptor[8] = height >> 8;
    descriptor[9] = 0x87;
    parts.push(descriptor);
    const palette = new Uint8Array(768);
    frame.palette.slice(0, 256).forEach((color, index) => {
      palette[index * 3] = color[0];
      palette[index * 3 + 1] = color[1];
      palette[index * 3 + 2] = color[2];
    });
    parts.push(palette);
    parts.push(new Uint8Array([0x08]));
    const compressed = lzwEncode(frame.indices);
    for (let offset = 0; offset < compressed.length; offset += 255) {
      const chunk = compressed.subarray(offset, offset + 255);
      parts.push(new Uint8Array([chunk.length]), chunk);
    }
    parts.push(new Uint8Array([0x00]));
  }
  parts.push(new Uint8Array([0x3b]));
  return new Blob(parts, { type: 'image/gif' });
}

function waitFor(target: EventTarget, event: string, timeout = 20000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error('The media file took too long to load.'));
    }, timeout);
    const onEvent = () => {
      cleanup();
      resolve();
    };
    const cleanup = () => {
      window.clearTimeout(timer);
      target.removeEventListener(event, onEvent);
    };
    target.addEventListener(event, onEvent, { once: true });
  });
}

async function loadVideo(file: File): Promise<{ video: HTMLVideoElement; url: string }> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;
  video.src = url;
  try {
    await waitFor(video, 'loadedmetadata');
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
  if (!Number.isFinite(video.duration) || video.duration <= 0) {
    URL.revokeObjectURL(url);
    throw new Error('This video has no readable duration. Try an MP4 or WebM file.');
  }
  return { video, url };
}

async function seekVideo(video: HTMLVideoElement, time: number): Promise<void> {
  if (Math.abs(video.currentTime - time) < 0.002) return;
  const done = waitFor(video, 'seeked', 8000);
  video.currentTime = Math.max(0, time);
  try {
    await done;
  } catch {
    throw new Error('The browser could not seek this video. Try another file.');
  }
}

export const mediaRunners: Record<string, (ctx: RunContext) => Promise<RunResult>> = {
  async 'audio-converter'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an audio file first.');
    const sampleRate = Math.round(n(ctx.values.sampleRate, 44100));
    const channelValue = s(ctx.values.channels, 'keep');
    ctx.progress('Decoding audio');
    const buffer = await decodeAudio(file);
    abortIfNeeded(ctx.signal);
    const channels = channelValue === 'keep' ? buffer.numberOfChannels : Number(channelValue);
    ctx.progress('Rendering ' + (sampleRate / 1000) + ' kHz audio');
    const rendered = await resample(buffer, sampleRate, channels);
    const blob = encodeWav(rendered);
    return blobResult(blob, outputName(file.name, '-converted', 'wav'), 'audio/wav', 'Converted audio', [
      { label: 'Before', value: formatBytes(file.size) },
      { label: 'After', value: formatBytes(blob.size) },
      { label: 'Duration', value: formatClock(rendered.duration) },
      { label: 'Format', value: 'PCM WAV, 16-bit' },
    ], 'WAV is uncompressed, so the file is usually larger than the source. Playback is lossless.');
  },

  async 'audio-trimmer'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose an audio file first.');
    ctx.progress('Decoding audio');
    const buffer = await decodeAudio(file);
    const start = Math.max(0, Math.min(buffer.duration, parseTimecode(s(ctx.values.start, '0'), buffer.duration)));
    const end = Math.min(buffer.duration, parseTimecode(s(ctx.values.end, String(buffer.duration)), buffer.duration));
    if (!(end > start)) throw new Error('The end time must come after the start time.');
    const fade = Math.max(0, Math.min(2, n(ctx.values.fade, 0)));
    ctx.progress('Trimming ' + formatClock(start) + ' to ' + formatClock(end));
    const trimmed = await trimBuffer(buffer, start, end, fade);
    const blob = encodeWav(trimmed);
    return blobResult(blob, outputName(file.name, '-trimmed', 'wav'), 'audio/wav', 'Trimmed audio', [
      { label: 'Before', value: formatClock(buffer.duration) },
      { label: 'After', value: formatClock(trimmed.duration) },
      { label: 'Size', value: formatBytes(blob.size) },
      { label: 'Fade', value: fade ? fade.toFixed(1) + ' s' : 'none' },
    ]);
  },

  async 'extract-audio'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose a video file first.');
    ctx.progress('Reading the audio track');
    const buffer = await decodeAudio(file);
    const blob = encodeWav(buffer);
    return blobResult(blob, outputName(file.name, '-audio', 'wav'), 'audio/wav', 'Extracted audio', [
      { label: 'Source', value: formatBytes(file.size) },
      { label: 'Audio', value: formatBytes(blob.size) },
      { label: 'Duration', value: formatClock(buffer.duration) },
      { label: 'Channels', value: String(buffer.numberOfChannels) },
    ], 'The video track is dropped. Audio is exported as uncompressed PCM WAV.');
  },

  async 'video-to-gif'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose a video file first.');
    const fps = Math.max(8, Math.min(15, Math.round(n(ctx.values.fps, 10))));
    const width = Math.max(160, Math.min(800, Math.round(n(ctx.values.width, 480))));
    const start = Math.max(0, n(ctx.values.start, 0));
    const duration = Math.max(0.5, Math.min(15, n(ctx.values.duration, 3)));
    ctx.progress('Loading video');
    const { video, url } = await loadVideo(file);
    try {
      const sourceWidth = video.videoWidth || width;
      const sourceHeight = video.videoHeight || width;
      const height = Math.max(2, Math.round((width * sourceHeight) / sourceWidth / 2) * 2);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('This browser cannot draw the video frames.');
      const available = Math.max(0.1, Math.min(duration, video.duration - start));
      const frameCount = Math.max(1, Math.round(available * fps));
      const frames: { indices: Uint8Array; palette: number[][]; delay: number }[] = [];
      for (let index = 0; index < frameCount; index += 1) {
        abortIfNeeded(ctx.signal);
        ctx.progress('Capturing frame ' + (index + 1) + ' of ' + frameCount);
        await seekVideo(video, Math.min(start + index / fps, video.duration - 0.01));
        context.drawImage(video, 0, 0, width, height);
        const image = context.getImageData(0, 0, width, height);
        const quantised = medianCut(image.data);
        frames.push({ indices: quantised.indices, palette: quantised.palette, delay: 100 / fps });
      }
      ctx.progress('Encoding GIF');
      const blob = encodeGif(width, height, frames);
      return blobResult(blob, outputName(file.name, '-animated', 'gif'), 'image/gif', 'Animated GIF', [
        { label: 'Frames', value: String(frames.length) },
        { label: 'Size', value: formatBytes(blob.size) },
        { label: 'Dimensions', value: width + ' x ' + height },
        { label: 'Frame rate', value: fps + ' fps' },
        { label: 'Duration', value: available.toFixed(1) + ' s' },
      ], 'GIF is limited to 256 colours per frame. Short clips and small widths produce the best results.');
    } finally {
      URL.revokeObjectURL(url);
    }
  },

  async 'video-compressor'(ctx) {
    const file = ctx.files[0];
    if (!file) throw new Error('Choose a video file first.');
    if (typeof MediaRecorder === 'undefined') throw new Error('This browser cannot encode video. Try a recent Chrome, Edge or Firefox.');
    const maxWidth = Math.max(320, Math.round(n(ctx.values.width, 1280)));
    const bitrate = Math.max(300000, Math.round(n(ctx.values.bitrate, 1500000)));
    const fps = Math.max(24, Math.min(60, Math.round(n(ctx.values.fps, 30))));
    ctx.progress('Loading video');
    const { video, url } = await loadVideo(file);
    try {
      if (video.videoWidth > maxWidth) video.width = maxWidth;
      const scale = Math.min(1, maxWidth / (video.videoWidth || maxWidth));
      const width = Math.max(2, Math.round((video.videoWidth || maxWidth) * scale / 2) * 2);
      const height = Math.max(2, Math.round((video.videoHeight || maxWidth) * scale / 2) * 2);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('This browser cannot draw video frames.');
      const canvasStream = canvas.captureStream(fps);
      const sourceStream = (video as HTMLVideoElement & { captureStream?: () => MediaStream }).captureStream?.();
      const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];
      if (sourceStream) tracks.push(...sourceStream.getAudioTracks());
      const stream = new MediaStream(tracks);
      const candidates = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
      const mimeType = candidates.find((candidate) => MediaRecorder.isTypeSupported(candidate)) || '';
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: bitrate } : { videoBitsPerSecond: bitrate });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      const stopped = new Promise<void>((resolve) => {
        recorder.onstop = () => resolve();
      });
      video.muted = false;
      video.volume = 0.35;
      recorder.start(1000);
      await video.play();
      let frame = 0;
      const draw = () => {
        if (video.ended || video.paused) return;
        context.drawImage(video, 0, 0, width, height);
        frame += 1;
        ctx.progress('Encoding ' + Math.min(99, Math.round((video.currentTime / video.duration) * 100)) + '%');
        requestAnimationFrame(draw);
      };
      requestAnimationFrame(draw);
      await new Promise<void>((resolve) => {
        video.addEventListener('ended', () => resolve(), { once: true });
      });
      recorder.stop();
      await stopped;
      stream.getTracks().forEach((track) => track.stop());
      const blob = new Blob(chunks, { type: mimeType || 'video/webm' });
      if (blob.size === 0) throw new Error('The encoder produced an empty file. Try a shorter clip or another browser.');
      const extension = (mimeType || 'video/webm').includes('mp4') ? 'mp4' : 'webm';
      return blobResult(blob, outputName(file.name, '-compressed', extension), mimeType || 'video/webm', 'Compressed video', [
        { label: 'Before', value: formatBytes(file.size) },
        { label: 'After', value: formatBytes(blob.size) },
        { label: 'Saved', value: blob.size < file.size ? Math.round(((file.size - blob.size) / file.size) * 100) + '%' : 'no saving' },
        { label: 'Resolution', value: width + ' x ' + height },
        { label: 'Bitrate', value: Math.round(bitrate / 1000) + ' kbps' },
      ], 'Encoding happens in real time while the clip plays. Keep this tab visible until it finishes.');
    } finally {
      URL.revokeObjectURL(url);
    }
  },
};