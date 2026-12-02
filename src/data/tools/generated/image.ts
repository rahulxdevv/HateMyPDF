import type { Field } from '../../../lib/tools/types';
import { IMAGE_FILE, aliases, makeTool, number, range, select, checkbox, type PresetTool } from './helpers';

const tools: PresetTool[] = [];
const quality = range('quality', 'Output quality', 90, 40, 100, 5, '%');
const format = (value = 'image/png') => select('format', 'Output format', value, [
  { value: 'image/png', label: 'PNG' },
  { value: 'image/jpeg', label: 'JPG' },
  { value: 'image/webp', label: 'WebP' },
]);

type Social = [string, string, number, number];
const social: Social[] = [
  ['Instagram Post', 'instagram-post', 1080, 1080],
  ['Instagram Portrait', 'instagram-portrait', 1080, 1350],
  ['Instagram Story', 'instagram-story', 1080, 1920],
  ['Instagram Reel Cover', 'instagram-reel-cover', 1080, 1920],
  ['Instagram Carousel', 'instagram-carousel', 1080, 1350],
  ['Instagram Profile', 'instagram-profile', 320, 320],
  ['Facebook Post', 'facebook-post', 1200, 630],
  ['Facebook Cover', 'facebook-cover', 851, 315],
  ['Facebook Story', 'facebook-story', 1080, 1920],
  ['Facebook Profile', 'facebook-profile', 320, 320],
  ['Facebook Event', 'facebook-event', 1920, 1080],
  ['Facebook Group Cover', 'facebook-group-cover', 1640, 856],
  ['X Post', 'x-post', 1600, 900],
  ['X Header', 'x-header', 1500, 500],
  ['X Profile', 'x-profile', 400, 400],
  ['X Card', 'x-card', 1200, 628],
  ['X Video', 'x-video', 1280, 720],
  ['LinkedIn Post', 'linkedin-post', 1200, 627],
  ['LinkedIn Banner', 'linkedin-banner', 1584, 396],
  ['LinkedIn Profile', 'linkedin-profile', 400, 400],
  ['LinkedIn Article', 'linkedin-article', 1200, 644],
  ['LinkedIn Logo', 'linkedin-logo', 300, 300],
  ['YouTube Thumbnail', 'youtube-thumbnail', 1280, 720],
  ['YouTube Banner', 'youtube-banner', 2560, 1440],
  ['YouTube Profile', 'youtube-profile', 800, 800],
  ['YouTube Shorts', 'youtube-shorts', 1080, 1920],
  ['YouTube Video', 'youtube-video', 1920, 1080],
  ['TikTok Video', 'tiktok-video', 1080, 1920],
  ['TikTok Profile', 'tiktok-profile', 200, 200],
  ['TikTok Cover', 'tiktok-cover', 1080, 1920],
  ['Pinterest Pin', 'pinterest-pin', 1000, 1500],
  ['Pinterest Board Cover', 'pinterest-board-cover', 600, 600],
  ['Pinterest Profile', 'pinterest-profile', 280, 280],
  ['Pinterest Idea Pin', 'pinterest-idea-pin', 1080, 1920],
  ['Snapchat Story', 'snapchat-story', 1080, 1920],
  ['Snapchat Geofilter', 'snapchat-geofilter', 1080, 1920],
  ['Snapchat Ad', 'snapchat-ad', 1080, 1920],
  ['WhatsApp Profile', 'whatsapp-profile', 500, 500],
  ['WhatsApp Status', 'whatsapp-status', 1080, 1920],
  ['WhatsApp Link Preview', 'whatsapp-link-preview', 1200, 630],
  ['Telegram Profile', 'telegram-profile', 512, 512],
  ['Telegram Channel Cover', 'telegram-channel-cover', 1280, 720],
  ['Telegram Sticker', 'telegram-sticker', 512, 512],
  ['Discord Avatar', 'discord-avatar', 128, 128],
  ['Discord Banner', 'discord-banner', 960, 540],
  ['Discord Emoji', 'discord-emoji', 128, 128],
  ['Discord Server Icon', 'discord-server-icon', 512, 512],
  ['Twitch Profile', 'twitch-profile', 256, 256],
  ['Twitch Banner', 'twitch-banner', 1200, 480],
  ['Twitch Panel', 'twitch-panel', 320, 100],
  ['Twitch Offline Screen', 'twitch-offline-screen', 1920, 1080],
  ['Spotify Cover', 'spotify-cover', 640, 640],
  ['Spotify Header', 'spotify-header', 2660, 1140],
  ['SoundCloud Cover', 'soundcloud-cover', 1000, 1000],
  ['SoundCloud Header', 'soundcloud-header', 2480, 520],
  ['Threads Post', 'threads-post', 1080, 1350],
  ['Threads Profile', 'threads-profile', 320, 320],
  ['Mastodon Header', 'mastodon-header', 1500, 500],
  ['Mastodon Avatar', 'mastodon-avatar', 400, 400],
  ['Bluesky Banner', 'bluesky-banner', 1500, 500],
  ['Bluesky Avatar', 'bluesky-avatar', 400, 400],
];

for (const [name, slug, width, height] of social) {
  tools.push(makeTool('convert', 'social-resize', 'resize-' + slug, name + ' Image Resizer',
    'Crop and resize any photo to the exact ' + width + ' x ' + height + ' px ' + name + ' frame, with no upload.',
    { file: IMAGE_FILE, action: 'Resize image', fields: [
      number('width', 'Width', width, { min: 1, step: 1, suffix: ' px', half: true }),
      number('height', 'Height', height, { min: 1, step: 1, suffix: ' px', half: true }),
      format('image/png'),
      quality,
    ] }));
}

for (const side of [480, 640, 800, 960, 1024, 1200, 1280, 1440, 1600, 1920, 2048, 2560, 3000, 3200, 3840]) {
  tools.push(makeTool('convert', 'image-compressor', 'compress-image-' + side + 'px', 'Compress Image to ' + side + ' px',
    'Resize the long edge to ' + side + ' pixels and encode an efficient WebP at 80% quality for faster page loads.',
    { file: IMAGE_FILE, action: 'Compress image', fields: [
      range('quality', 'Output quality', 80, 40, 100, 5, '%'),
      number('maxSide', 'Maximum long edge', side, { min: 0, step: 100, suffix: ' px' }),
      select('format', 'Output format', 'image/webp', [{ value: 'image/webp', label: 'WebP - smallest' }, { value: 'image/jpeg', label: 'JPG - compatible' }, { value: 'image/png', label: 'PNG - lossless' }]),
    ] }));
}
for (const mime of ['image/jpeg', 'image/webp']) {
  for (const q of [60, 70, 80, 85, 90, 95, 100]) {
    const label = mime === 'image/jpeg' ? 'JPG' : 'WebP';
    tools.push(makeTool('convert', 'image-compressor', 'compress-' + label.toLowerCase() + '-' + q, label + ' Compression at ' + q + '% Quality',
      'Re-encode an image as ' + label + ' at ' + q + '% quality, keeping the original dimensions and stripping unnecessary metadata.',
      { file: IMAGE_FILE, action: 'Compress image', fields: [
        range('quality', 'Output quality', q, 40, 100, 5, '%'),
        number('maxSide', 'Maximum long edge', 0, { min: 0, step: 100, suffix: ' px', help: 'Set 0 to keep the original dimensions.' }),
        select('format', 'Output format', mime, [{ value: 'image/webp', label: 'WebP - smallest' }, { value: 'image/jpeg', label: 'JPG - compatible' }, { value: 'image/png', label: 'PNG - lossless' }]),
      ] }));
  }
}

const RATIOS = [
  ['1:1', 'Square'], ['4:5', 'Portrait 4:5'], ['5:4', 'Landscape 5:4'], ['4:3', 'Classic 4:3'], ['3:4', 'Portrait 3:4'],
  ['3:2', 'Photo 3:2'], ['2:3', 'Portrait 2:3'], ['16:9', 'Widescreen 16:9'], ['9:16', 'Vertical 9:16'], ['2:1', 'Wide 2:1'],
  ['1:2', 'Tall 1:2'], ['21:9', 'Cinema 21:9'], ['9:21', 'Vertical cinema 9:21'], ['5:3', 'Wide 5:3'], ['3:5', 'Tall 3:5'],
  ['7:5', 'Photo 7:5'], ['5:7', 'Portrait 7:5'], ['8:10', 'Print 8:10'], ['10:8', 'Print 10:8'], ['1.91:1', 'Link preview 1.91:1'],
  ['1:1.91', 'Vertical link 1:1.91'], ['6:4', 'Wide 6:4'], ['4:6', 'Tall 4:6'], ['7:4', 'Wide 7:4'], ['4:7', 'Tall 4:7'],
  ['8:5', 'Wide 8:5'], ['5:8', 'Tall 5:8'], ['10:16', 'Portrait 10:16'], ['16:10', 'Wide 16:10'], ['2.35:1', 'Anamorphic 2.35:1'],
] as const;
const ratioOptions = RATIOS.map(([value, label]) => ({ value, label }));
for (const [ratio, label] of RATIOS) {
  tools.push(makeTool('convert', 'crop-image', 'crop-image-' + ratio.replace('.', '-').replace(':', '-'), 'Crop Image to ' + label,
    'Crop a photo to a centred ' + label.toLowerCase() + ' frame (' + ratio + ') without uploading it anywhere.',
    { file: IMAGE_FILE, action: 'Crop image', fields: [
      select('aspect', 'Aspect ratio', ratio, ratioOptions),
      number('x', 'Left offset', 0, { min: 0, step: 1, suffix: ' px', half: true }),
      number('y', 'Top offset', 0, { min: 0, step: 1, suffix: ' px', half: true }),
      number('width', 'Crop width', 0, { min: 0, step: 1, suffix: ' px', half: true }),
      number('height', 'Crop height', 0, { min: 0, step: 1, suffix: ' px', half: true }),
    ] }));
}

const PRINTS = [
  ['4 x 6 in', 1200, 1800], ['5 x 7 in', 1500, 2100], ['6 x 8 in', 1800, 2400], ['8 x 10 in', 2400, 3000],
  ['8.5 x 11 in', 2550, 3300], ['11 x 14 in', 3300, 4200], ['11 x 17 in', 3300, 5100], ['12 x 18 in', 3600, 5400],
  ['16 x 20 in', 4800, 6000], ['16 x 24 in', 4800, 7200], ['18 x 24 in', 5400, 7200], ['20 x 24 in', 6000, 7200],
  ['20 x 30 in', 6000, 9000], ['24 x 30 in', 7200, 9000], ['24 x 36 in', 7200, 10800], ['30 x 40 in', 9000, 12000],
  ['36 x 48 in', 10800, 12000], ['A4 at 300 DPI', 2480, 3508], ['A3 at 300 DPI', 3508, 4961], ['Square print 3000 px', 3000, 3000],
] as const;
for (const [label, width, height] of PRINTS) {
  tools.push(makeTool('convert', 'resize-image', 'resize-print-' + String(width) + 'x' + String(height), 'Resize for Print (' + label + ')',
    'Scale a photo to ' + width + ' x ' + height + ' pixels, the 300 DPI pixel size for a ' + label + ' print.',
    { file: IMAGE_FILE, action: 'Resize image', fields: [
      number('width', 'Width', width, { min: 1, step: 1, suffix: ' px', half: true }),
      number('height', 'Height', height, { min: 1, step: 1, suffix: ' px', half: true }),
      range('percent', 'Or scale by', 100, 10, 400, 5, '%'),
      checkbox('keepAspect', 'Keep aspect ratio', true),
      format('image/jpeg'),
      quality,
    ] }));
}

export const imagePresetTools: PresetTool[] = tools;
export const imagePresetAliases = aliases(tools);