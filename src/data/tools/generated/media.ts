import { aliases, makeTool, number, range, select, type PresetTool } from './helpers';

const AUDIO_FILE = { accept: 'audio/*,video/*', label: 'Audio or video file' };
const VIDEO_FILE = { accept: 'video/*', label: 'Video file' };
const tools: PresetTool[] = [];
const rates = [8000, 11025, 16000, 22050, 32000, 44100, 48000, 96000];
const rateOptions = rates.map((value) => ({ value: String(value), label: (value / 1000) + ' kHz' }));
for (const rate of rates) {
  for (const channels of ['1', '2']) {
    const channelLabel = channels === '1' ? 'Mono' : 'Stereo';
    tools.push(makeTool('media', 'audio-converter', 'audio-' + (rate / 1000).toString().replace('.', '-') + 'khz-' + channelLabel.toLowerCase(), (rate / 1000) + ' kHz ' + channelLabel + ' Audio Converter',
      'Convert any audio or video track to uncompressed 16-bit PCM WAV at ' + (rate / 1000) + ' kHz ' + channelLabel.toLowerCase() + ', entirely on this device.',
      { file: AUDIO_FILE, action: 'Convert audio', fields: [
        select('sampleRate', 'Sample rate', String(rate), rateOptions, { half: true }),
        select('channels', 'Channels', channels, [{ value: 'keep', label: 'Keep original' }, { value: '1', label: 'Mono' }, { value: '2', label: 'Stereo' }], { half: true }),
      ] }));
  }
}
const audioPresets = [
  ['voice-memo', 'Voice Memo WAV', 'Turn a voice recording into a compact 16 kHz mono WAV that is easy to transcribe or archive.', 16000, '1'],
  ['podcast', 'Podcast WAV', 'Prepare a podcast episode as 44.1 kHz stereo PCM WAV for editing and mastering.', 44100, '2'],
  ['cd-audio', 'CD Quality WAV', 'Convert audio to the 44.1 kHz stereo PCM format used by audio CDs.', 44100, '2'],
  ['video-editing', 'Video Editing WAV', 'Create a 48 kHz stereo WAV that matches the standard audio rate for video timelines.', 48000, '2'],
] as const;
for (const [slug, name, desc, rate, channels] of audioPresets) {
  tools.push(makeTool('media', 'audio-converter', 'audio-' + slug, name, desc,
    { file: AUDIO_FILE, action: 'Convert audio', fields: [
      select('sampleRate', 'Sample rate', String(rate), rateOptions, { half: true }),
      select('channels', 'Channels', channels, [{ value: 'keep', label: 'Keep original' }, { value: '1', label: 'Mono' }, { value: '2', label: 'Stereo' }], { half: true }),
    ] }));
}

const videoPresets = [
  ['480p-web', '480p Web Video', 'Compress video to 480p at 0.8 Mbps for quick web previews and small uploads.', '640', '800000', '30'],
  ['720p-web', '720p Web Video', 'Compress video to 720p at 1.5 Mbps for a clean balance of size and sharpness.', '854', '1500000', '30'],
  ['1080p-web', '1080p Web Video', 'Compress video to 1080p at 3 Mbps for presentation, course or social uploads.', '1280', '3000000', '30'],
  ['1080p-sharp', 'Sharp 1080p Video', 'Keep 1080p detail at 5 Mbps and 30 fps for editing handoff or high-quality sharing.', '1920', '5000000', '30'],
  ['social-vertical', 'Social Video Compressor', 'Compress a vertical clip at 1080 px wide and 2.5 Mbps for fast mobile playback.', '1080', '2500000', '30'],
  ['cinematic-24', 'Cinematic 24 fps Compressor', 'Re-encode at 1080p, 24 fps and 3 Mbps for a smaller cinematic cut.', '1920', '3000000', '24'],
] as const;
for (const [slug, name, desc, width, bitrate, fps] of videoPresets) {
  tools.push(makeTool('media', 'video-compressor', 'video-' + slug, name, desc + ' No file leaves the browser.',
    { file: VIDEO_FILE, action: 'Compress video', fields: [
      select('width', 'Maximum width', width, [{ value: '640', label: '640 px' }, { value: '854', label: '854 px' }, { value: '1080', label: '1080 px' }, { value: '1280', label: '1280 px' }, { value: '1920', label: '1920 px' }], { half: true }),
      select('bitrate', 'Video bitrate', bitrate, [{ value: '800000', label: '0.8 Mbps - small' }, { value: '1500000', label: '1.5 Mbps - balanced' }, { value: '2500000', label: '2.5 Mbps - sharp' }, { value: '3000000', label: '3 Mbps - sharp' }, { value: '5000000', label: '5 Mbps - high' }], { half: true }),
      select('fps', 'Frame rate cap', fps, [{ value: '24', label: '24 fps' }, { value: '30', label: '30 fps' }, { value: '60', label: '60 fps' }], { half: true }),
    ] }));
}

const gifPresets = [
  ['tiny', 'Tiny Video to GIF', 'Make a 320 px, 8 fps GIF from a short clip for chat and lightweight previews.', 320, 8],
  ['standard', 'Standard Video to GIF', 'Create a 480 px, 10 fps GIF that balances motion and file size.', 480, 10],
  ['detail', 'Detailed Video to GIF', 'Render a 640 px, 12 fps GIF with more detail for documentation and demos.', 640, 12],
  ['large', 'Large Video to GIF', 'Export an 800 px, 15 fps GIF for a sharper loop when file size is less important.', 800, 15],
] as const;
for (const [slug, name, desc, width, fps] of gifPresets) {
  tools.push(makeTool('media', 'video-to-gif', 'gif-' + slug, name, desc,
    { file: VIDEO_FILE, action: 'Create GIF', fields: [
      number('start', 'Start time', 0, { min: 0, step: 0.1, suffix: ' s', half: true }),
      number('duration', 'Duration', 3, { min: 0.5, max: 15, step: 0.5, suffix: ' s', half: true }),
      select('fps', 'Frames per second', String(fps), [{ value: '8', label: '8 fps' }, { value: '10', label: '10 fps' }, { value: '12', label: '12 fps' }, { value: '15', label: '15 fps' }], { half: true }),
      select('width', 'Width', String(width), [{ value: '320', label: '320 px' }, { value: '480', label: '480 px' }, { value: '640', label: '640 px' }, { value: '800', label: '800 px' }], { half: true }),
    ] }));
}

export const mediaPresetTools: PresetTool[] = tools;
export const mediaPresetAliases = aliases(tools);
