/* Waveform trim control: draggable start/end handles, seek and play. Runs fully in the browser. */

export interface TrimOptions {
  start: number;
  end: number;
  onChange: (start: number, end: number) => void;
}

export interface Trimmer {
  duration: number;
  setRange(start: number, end: number): void;
  destroy(): void;
}

const BARS = 240;
const MIN_GAP = 0.05;

function clock(seconds: number): string {
  const safe = Math.max(0, seconds);
  const minutes = Math.floor(safe / 60);
  const rest = safe - minutes * 60;
  return minutes + ':' + rest.toFixed(2).padStart(5, '0');
}

function peaksOf(buffer: AudioBuffer): Float32Array {
  const data = buffer.getChannelData(0);
  const size = Math.max(1, Math.floor(data.length / BARS));
  const peaks = new Float32Array(BARS);
  let max = 0;
  for (let bar = 0; bar < BARS; bar++) {
    let peak = 0;
    const from = bar * size;
    const to = Math.min(data.length, from + size);
    for (let i = from; i < to; i++) {
      const value = Math.abs(data[i]);
      if (value > peak) peak = value;
    }
    peaks[bar] = peak;
    if (peak > max) max = peak;
  }
  if (max > 0) for (let bar = 0; bar < BARS; bar++) peaks[bar] /= max;
  return peaks;
}

export async function mountTrimmer(host: HTMLElement, file: File, options: TrimOptions): Promise<Trimmer> {
  host.innerHTML =
    '<div class="rounded-xl border border-white/[0.07] bg-[#0E0F10] p-3">' +
      '<div class="relative h-[168px] w-full cursor-pointer select-none touch-none" data-wave>' +
        '<canvas class="absolute inset-0 h-full w-full" data-canvas></canvas>' +
        '<div class="pointer-events-none absolute inset-y-0 left-0 bg-[#0E0F10]/70" data-shade-left></div>' +
        '<div class="pointer-events-none absolute inset-y-0 right-0 bg-[#0E0F10]/70" data-shade-right></div>' +
        '<div class="pointer-events-none absolute inset-y-0 w-px bg-white" data-playhead style="left:0"></div>' +
        '<button type="button" class="absolute inset-y-0 w-3 -translate-x-1/2 cursor-ew-resize rounded-sm bg-[#22c55e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white" data-handle="start" role="slider" aria-label="Start time" tabindex="0"></button>' +
        '<button type="button" class="absolute inset-y-0 w-3 -translate-x-1/2 cursor-ew-resize rounded-sm bg-[#22c55e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white" data-handle="end" role="slider" aria-label="End time" tabindex="0"></button>' +
      '</div>' +
      '<div class="mt-3 flex items-center gap-3">' +
        '<button type="button" class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#22c55e] text-[#06130a] transition-colors hover:bg-[#4ade80]" data-play aria-label="Play">' +
          '<svg viewBox="0 0 24 24" fill="currentColor" class="h-4 w-4" aria-hidden="true" data-play-icon><path d="M7 5v14l12-7z"/></svg>' +
        '</button>' +
        '<span class="font-mono text-[11.5px] text-neutral-400" data-clock>0:00.00</span>' +
        '<span class="ml-auto font-mono text-[11.5px] text-neutral-500" data-selection></span>' +
      '</div>' +
    '</div>';

  const wave = host.querySelector<HTMLElement>('[data-wave]')!;
  const canvas = host.querySelector<HTMLCanvasElement>('[data-canvas]')!;
  const shadeLeft = host.querySelector<HTMLElement>('[data-shade-left]')!;
  const shadeRight = host.querySelector<HTMLElement>('[data-shade-right]')!;
  const playhead = host.querySelector<HTMLElement>('[data-playhead]')!;
  const handles = {
    start: host.querySelector<HTMLElement>('[data-handle="start"]')!,
    end: host.querySelector<HTMLElement>('[data-handle="end"]')!,
  };
  const playButton = host.querySelector<HTMLButtonElement>('[data-play]')!;
  const playIcon = host.querySelector<SVGElement>('[data-play-icon]')!;
  const clockText = host.querySelector<HTMLElement>('[data-clock]')!;
  const selection = host.querySelector<HTMLElement>('[data-selection]')!;

  const context = new AudioContext();
  let buffer: AudioBuffer;
  try {
    buffer = await context.decodeAudioData(await file.arrayBuffer());
  } finally {
    void context.close();
  }
  const duration = buffer.duration;
  const peaks = peaksOf(buffer);
  const url = URL.createObjectURL(file);
  const audio = new Audio(url);
  audio.preload = 'auto';

  let start = Math.max(0, Math.min(options.start, duration));
  let end = Math.max(start + MIN_GAP, Math.min(options.end || duration, duration));
  let width = 0;

  function paintCanvas(): void {
    const rect = wave.getBoundingClientRect();
    width = rect.width;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);
    const slot = rect.width / BARS;
    const mid = rect.height / 2;
    for (let bar = 0; bar < BARS; bar++) {
      const time = (bar / BARS) * duration;
      const inside = time >= start && time <= end;
      const height = Math.max(2, peaks[bar] * (rect.height * 0.86));
      ctx.fillStyle = inside ? 'rgba(34,197,94,0.85)' : 'rgba(255,255,255,0.22)';
      ctx.fillRect(bar * slot + slot * 0.2, mid - height / 2, Math.max(1, slot * 0.6), height);
    }
  }

  function percentOf(time: number): number {
    return duration > 0 ? (time / duration) * 100 : 0;
  }

  function paintRange(): void {
    shadeLeft.style.width = percentOf(start) + '%';
    shadeRight.style.width = 100 - percentOf(end) + '%';
    handles.start.style.left = percentOf(start) + '%';
    handles.end.style.left = percentOf(end) + '%';
    handles.start.setAttribute('aria-valuenow', start.toFixed(2));
    handles.end.setAttribute('aria-valuenow', end.toFixed(2));
    selection.textContent = 'Keep ' + clock(end - start) + ' of ' + clock(duration);
    paintCanvas();
  }

  function commit(): void {
    paintRange();
    options.onChange(Number(start.toFixed(2)), Number(end.toFixed(2)));
  }

  function seek(time: number): void {
    const clamped = Math.max(0, Math.min(duration, time));
    audio.currentTime = clamped;
    playhead.style.left = percentOf(clamped) + '%';
    clockText.textContent = clock(clamped);
  }

  function timeAt(clientX: number): number {
    const rect = wave.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return ratio * duration;
  }

  let dragging: 'start' | 'end' | null = null;

  function onPointerDown(event: PointerEvent): void {
    const target = event.target as HTMLElement;
    const handle = target.closest<HTMLElement>('[data-handle]');
    if (handle) {
      dragging = handle.dataset.handle as 'start' | 'end';
      handle.setPointerCapture(event.pointerId);
      event.preventDefault();
      return;
    }
    seek(timeAt(event.clientX));
  }

  function onPointerMove(event: PointerEvent): void {
    if (!dragging) return;
    const time = timeAt(event.clientX);
    if (dragging === 'start') start = Math.min(time, end - MIN_GAP);
    else end = Math.max(time, start + MIN_GAP);
    start = Math.max(0, start);
    end = Math.min(duration, end);
    commit();
  }

  function onPointerUp(): void {
    dragging = null;
  }

  function onKey(event: KeyboardEvent): void {
    const target = event.target as HTMLElement;
    const handle = target.dataset.handle as 'start' | 'end' | undefined;
    if (!handle) return;
    const step = event.shiftKey ? 1 : 0.1;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const delta = event.key === 'ArrowRight' ? step : -step;
    if (handle === 'start') start = Math.max(0, Math.min(end - MIN_GAP, start + delta));
    else end = Math.min(duration, Math.max(start + MIN_GAP, end + delta));
    commit();
  }

  function togglePlay(): void {
    if (audio.paused) {
      if (audio.currentTime < start || audio.currentTime >= end) audio.currentTime = start;
      void audio.play();
    } else {
      audio.pause();
    }
  }

  function onTime(): void {
    if (!audio.paused && audio.currentTime >= end) audio.pause();
    playhead.style.left = percentOf(audio.currentTime) + '%';
    clockText.textContent = clock(audio.currentTime);
  }

  function onPlayState(): void {
    playIcon.innerHTML = audio.paused
      ? '<path d="M7 5v14l12-7z"/>'
      : '<path d="M6 5h4v14H6zM14 5h4v14h-4z"/>';
    playButton.setAttribute('aria-label', audio.paused ? 'Play' : 'Pause');
  }

  const resize = () => paintRange();
  wave.addEventListener('pointerdown', onPointerDown);
  wave.addEventListener('pointermove', onPointerMove);
  wave.addEventListener('pointerup', onPointerUp);
  wave.addEventListener('pointercancel', onPointerUp);
  wave.addEventListener('keydown', onKey);
  playButton.addEventListener('click', togglePlay);
  audio.addEventListener('timeupdate', onTime);
  audio.addEventListener('play', onPlayState);
  audio.addEventListener('pause', onPlayState);
  window.addEventListener('resize', resize);

  clockText.textContent = clock(0);
  paintRange();
  options.onChange(Number(start.toFixed(2)), Number(end.toFixed(2)));

  return {
    duration,
    setRange(nextStart: number, nextEnd: number) {
      if (!Number.isFinite(nextStart) || !Number.isFinite(nextEnd)) return;
      start = Math.max(0, Math.min(nextStart, duration - MIN_GAP));
      end = Math.min(duration, Math.max(nextEnd, start + MIN_GAP));
      paintRange();
    },
    destroy() {
      audio.pause();
      URL.revokeObjectURL(url);
      window.removeEventListener('resize', resize);
    },
  };
}
