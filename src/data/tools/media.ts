import type { Tool } from '../../lib/tools/types';

const audio = { accept: 'audio/*,video/*', label: 'Audio or video file' };

export const mediaTools: Tool[] = [
  {
    slug: 'audio-converter',
    name: 'Audio Converter',
    category: 'media',
    desc: 'Decode MP3, OGG, M4A or WAV audio and export a clean PCM WAV file.',
    kind: 'file',
    file: audio,
    action: 'Convert audio',
    fields: [
      { id: 'sampleRate', label: 'Sample rate', type: 'select', value: '44100', half: true, options: [
        { value: '44100', label: '44.1 kHz - CD quality' },
        { value: '48000', label: '48 kHz - video' },
        { value: '22050', label: '22.05 kHz - voice' },
      ] },
      { id: 'channels', label: 'Channels', type: 'select', value: 'keep', half: true, options: [
        { value: 'keep', label: 'Keep original' },
        { value: '1', label: 'Mono' },
        { value: '2', label: 'Stereo' },
      ] },
    ],
  },
  {
    slug: 'audio-trimmer',
    name: 'Audio Trimmer',
    category: 'media',
    desc: 'Cut a precise section out of any audio file and download it as WAV.',
    kind: 'file',
    file: audio,
    action: 'Trim audio',
    fields: [
      { id: 'start', label: 'Start time', type: 'text', value: '0', mono: true, half: true, placeholder: '12.5 or 01:12' },
      { id: 'end', label: 'End time', type: 'text', value: '', mono: true, half: true, placeholder: 'Leave empty for the end' },
      { id: 'fade', label: 'Fade in/out', type: 'range', min: 0, max: 2, step: 0.1, value: 0, suffix: ' s' },
    ],
  },
  {
    slug: 'extract-audio',
    name: 'Extract Audio from Video',
    category: 'media',
    desc: 'Pull the audio track out of an MP4 or WebM video into a WAV file.',
    kind: 'file',
    file: { accept: 'video/*', label: 'Video file' },
    action: 'Extract audio',
  },
  {
    slug: 'video-to-gif',
    name: 'Video to GIF',
    category: 'media',
    desc: 'Turn a short video clip into an animated GIF with adjustable size and frame rate.',
    kind: 'file',
    file: { accept: 'video/*', label: 'Video file' },
    action: 'Create GIF',
    fields: [
      { id: 'start', label: 'Start time', type: 'number', value: 0, min: 0, step: 0.1, suffix: ' s', half: true },
      { id: 'duration', label: 'Duration', type: 'number', value: 3, min: 0.5, max: 15, step: 0.5, suffix: ' s', half: true },
      { id: 'fps', label: 'Frames per second', type: 'select', value: '10', half: true, options: [
        { value: '8', label: '8 fps' },
        { value: '10', label: '10 fps' },
        { value: '12', label: '12 fps' },
        { value: '15', label: '15 fps' },
      ] },
      { id: 'width', label: 'Width', type: 'select', value: '480', half: true, options: [
        { value: '320', label: '320 px' },
        { value: '480', label: '480 px' },
        { value: '640', label: '640 px' },
        { value: '800', label: '800 px' },
      ] },
    ],
  },
  {
    slug: 'video-compressor',
    name: 'Video Compressor',
    category: 'media',
    desc: 'Re-encode a video at a smaller resolution and bitrate to reduce its size.',
    kind: 'file',
    file: { accept: 'video/*', label: 'Video file' },
    action: 'Compress video',
    fields: [
      { id: 'width', label: 'Maximum width', type: 'select', value: '1280', half: true, options: [
        { value: '640', label: '640 px' },
        { value: '854', label: '854 px' },
        { value: '1280', label: '1280 px' },
        { value: '1920', label: '1920 px' },
      ] },
      { id: 'bitrate', label: 'Video bitrate', type: 'select', value: '1500000', half: true, options: [
        { value: '800000', label: '0.8 Mbps - small' },
        { value: '1500000', label: '1.5 Mbps - balanced' },
        { value: '3000000', label: '3 Mbps - sharp' },
      ] },
      { id: 'fps', label: 'Frame rate cap', type: 'select', value: '30', half: true, options: [
        { value: '24', label: '24 fps' },
        { value: '30', label: '30 fps' },
        { value: '60', label: '60 fps' },
      ] },
    ],
  },
];