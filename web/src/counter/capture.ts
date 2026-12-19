/**
 * Camera capture on the phone: raw video is drawn to a tiny 160x120 canvas,
 * reduced to a 16x12 grid of per-cell displacements per frame, and discarded.
 * No frame, still or clip is ever uploaded.
 */
import { type MotionSample } from './dsp';
import { MotionExtractor } from './motion';

export interface FrameData {
  /** seconds since count start */
  ts: number;
  cells: Float32Array;
  brightness: number;
  diff: number;
}

export type Facing = 'environment' | 'user';

/** A recorded video must be at least this long to be counted. */
export const MIN_FILE_SECONDS = 24;

export class CameraCapture {
  private video: HTMLVideoElement | null = null;
  /** Hidden, always-attached video the pixels are read from. The on-screen preview
   *  element unmounts between screens, and some browsers pause detached videos. */
  private proc: HTMLVideoElement;
  private stream: MediaStream | null = null;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private prevGray: Float32Array | null = null;
  private motionEx = new MotionExtractor(160, 120);
  private lastProcessed = -1;
  private raf = 0;
  private stopLoopFn: (() => void) | null = null;
  facing: Facing = 'environment';
  /** true while the pixels come from a chosen video file instead of the camera */
  fileMode = false;
  /** length of the chosen video in seconds */
  fileDuration = 0;
  private fileUrl: string | null = null;
  torchOn = false;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 160;
    this.canvas.height = 120;
    const c = this.canvas.getContext('2d', { willReadFrequently: true });
    if (!c) throw new Error('canvas 2d unavailable');
    this.ctx = c;
    this.proc = document.createElement('video');
    this.proc.muted = true;
    this.proc.playsInline = true;
    this.proc.setAttribute('playsinline', '');
    this.proc.setAttribute('aria-hidden', 'true');
    this.proc.style.cssText =
      'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1';
  }

  get hasStream(): boolean {
    return !!this.stream && this.stream.getVideoTracks().some((t) => t.readyState === 'live');
  }

  private get track(): MediaStreamTrack | null {
    return this.stream?.getVideoTracks()[0] ?? null;
  }

  isReady(): boolean {
    const v = this.proc;
    return v.readyState >= 2 && v.videoWidth > 0 && (this.fileMode || this.hasStream);
  }

  async start(video: HTMLVideoElement, facing: Facing = 'environment'): Promise<void> {
    this.stopStream();
    this.video = video;
    this.facing = facing;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('camera_unavailable');
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: facing },
        width: { ideal: 640 },
        height: { ideal: 480 },
        frameRate: { ideal: 15, max: 24 },
      },
    });
    this.stream = stream;
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    await video.play().catch(() => undefined);
    if (!this.proc.isConnected) document.body.appendChild(this.proc);
    this.proc.srcObject = stream;
    await this.proc.play().catch(() => undefined);
    this.prevGray = null;
    this.torchOn = false;
  }

  stopStream(): void {
    this.stopLoop();
    if (this.fileUrl) {
      try {
        this.proc.pause();
        this.proc.removeAttribute('src');
        this.proc.load();
      } catch {
        /* ignore */
      }
      URL.revokeObjectURL(this.fileUrl);
      this.fileUrl = null;
    }
    this.fileMode = false;
    this.fileDuration = 0;
    if (this.stream) {
      for (const t of this.stream.getTracks()) t.stop();
      this.stream = null;
    }
    try {
      this.proc.srcObject = null;
    } catch {
      /* ignore */
    }
    if (this.video) {
      try {
        this.video.srcObject = null;
      } catch {
        /* ignore */
      }
    }
  }

  /**
   * Count from a video the parent already recorded. The file is decoded by the
   * browser on this phone and read exactly like the live camera; it is never
   * uploaded. Resolves with the video's length in seconds.
   */
  async startFile(file: File): Promise<number> {
    this.stopStream();
    const v = this.proc;
    if (!v.isConnected) document.body.appendChild(v);
    const url = URL.createObjectURL(file);
    this.fileUrl = url;
    v.srcObject = null;
    v.loop = false;
    v.muted = true;
    await new Promise<void>((resolve, reject) => {
      const done = (err?: Error) => {
        v.removeEventListener('loadeddata', onOk);
        v.removeEventListener('error', onBad);
        window.clearTimeout(timer);
        if (err) reject(err);
        else resolve();
      };
      const onOk = () => done();
      const onBad = () => done(new Error('video_unreadable'));
      const timer = window.setTimeout(() => done(new Error('video_unreadable')), 15000);
      v.addEventListener('loadeddata', onOk);
      v.addEventListener('error', onBad);
      v.src = url;
      v.load();
    }).catch((err) => {
      this.stopStream();
      throw err;
    });
    const duration = v.duration;
    if (!Number.isFinite(duration) || duration < MIN_FILE_SECONDS) {
      this.stopStream();
      throw new Error('video_too_short');
    }
    this.fileMode = true;
    this.fileDuration = duration;
    this.prevGray = null;
    return duration;
  }

  /** Start the chosen video from its beginning (called as the settle countdown begins). */
  async playFile(): Promise<void> {
    if (!this.fileMode) return;
    try {
      this.proc.currentTime = 0;
      await this.proc.play();
    } catch {
      /* the count will be declined if no frames arrive */
    }
  }

  /** Stop the stream and clear references (when leaving setup/result). */
  dispose(): void {
    this.stopStream();
    this.video = null;
    this.proc.remove();
  }

  async switchCamera(video: HTMLVideoElement): Promise<Facing> {
    const next: Facing = this.facing === 'environment' ? 'user' : 'environment';
    await this.start(video, next);
    return next;
  }

  torchSupported(): boolean {
    const t = this.track;
    if (!t) return false;
    try {
      const caps = (t.getCapabilities?.() ?? {}) as { torch?: boolean };
      return !!caps.torch;
    } catch {
      return false;
    }
  }

  async setTorch(on: boolean): Promise<boolean> {
    const t = this.track;
    if (!t) return false;
    try {
      await t.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] });
      this.torchOn = on;
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Freeze (or release) auto-exposure, white balance and focus for the count, where
   * the browser allows it. A camera that keeps re-adjusting changes the brightness of
   * the whole frame; the DSP also rejects that, this simply removes it at the source.
   */
  async lockExposure(on: boolean): Promise<boolean> {
    const t = this.track;
    if (!t) return false;
    try {
      const caps = (t.getCapabilities?.() ?? {}) as Record<string, unknown>;
      const mode = on ? 'manual' : 'continuous';
      const adv: Record<string, unknown> = {};
      for (const key of ['exposureMode', 'whiteBalanceMode', 'focusMode']) {
        const modes = caps[key];
        if (Array.isArray(modes) && modes.includes(mode)) adv[key] = mode;
      }
      if (!Object.keys(adv).length) return false;
      if (this.torchOn) adv.torch = true; // advanced constraints replace earlier ones
      await t.applyConstraints({ advanced: [adv as MediaTrackConstraintSet] });
      return true;
    } catch {
      return false;
    }
  }

  /** Draw the current video frame to the 160x120 canvas and return RGBA pixels. */
  private drawSmall(): ImageData | null {
    if (!this.isReady()) return null;
    this.ctx.drawImage(this.proc, 0, 0, 160, 120);
    try {
      return this.ctx.getImageData(0, 0, 160, 120);
    } catch {
      return null;
    }
  }

  /** Quick brightness sample for the setup screen's light check (does not touch prevGray). */
  measureBrightness(): number | null {
    const img = this.drawSmall();
    if (!img) return null;
    const d = img.data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) {
      sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    }
    return sum / (160 * 120);
  }

  /** Capture one still (320x240 JPEG data URL) for the heat overlay. Never uploaded. */
  grabStill(): string | null {
    if (!this.isReady()) return null;
    try {
      const c = document.createElement('canvas');
      c.width = 320;
      c.height = 240;
      const x = c.getContext('2d');
      if (!x) return null;
      x.drawImage(this.proc, 0, 0, 320, 240);
      return c.toDataURL('image/jpeg', 0.62);
    } catch {
      return null;
    }
  }

  /** Convert the current frame to cell means + whole-frame motion. */
  private processFrame(ts: number): FrameData | null {
    const img = this.drawSmall();
    if (!img) return null;
    const d = img.data;
    const w = 160;
    const h = 120;
    const gray = new Float32Array(w * h);
    let bright = 0;
    for (let p = 0, i = 0; p < gray.length; p++, i += 4) {
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      gray[p] = lum;
      bright += lum;
    }
    // Per-cell vertical + horizontal displacement (see motion.ts).
    const cells = this.motionEx.push(gray);
    let diff = 0;
    if (this.prevGray) {
      let acc = 0;
      for (let i = 0; i < gray.length; i++) acc += Math.abs(gray[i] - this.prevGray[i]);
      diff = acc / gray.length;
    }
    this.prevGray = gray;
    return { ts, cells, brightness: bright / (w * h), diff };
  }

  /**
   * Run the capture loop for `durationSec`: processes at ~15 fps (throttled from
   * requestAnimationFrame so timestamps stay accurate even if the display is 60/120 Hz).
   */
  startLoop(opts: {
    durationSec: number;
    onFrame: (f: FrameData) => void;
    onProgress?: (elapsed: number, fraction: number) => void;
    onDone?: () => void;
    /** keep the motion tracker's reference from a preceding warm-up */
    keepWarm?: boolean;
  }): () => void {
    this.stopLoop();
    this.prevGray = null;
    if (!opts.keepWarm) this.motionEx.reset();
    this.lastProcessed = -1;
    const t0 = performance.now();
    let stopped = false;
    const minGap = 1000 / 15 - 4;
    const loop = () => {
      if (stopped) return;
      const now = performance.now();
      const elapsed = (now - t0) / 1000;
      if (now - this.lastProcessed >= minGap) {
        const f = this.processFrame(elapsed);
        this.lastProcessed = now;
        if (f) opts.onFrame(f);
      }
      opts.onProgress?.(elapsed, Math.min(1, elapsed / opts.durationSec));
      if (elapsed >= opts.durationSec) {
        stopped = true;
        this.stopLoopFn = null;
        opts.onDone?.();
        return;
      }
      this.raf = requestAnimationFrame(loop);
    };
    this.stopLoopFn = () => {
      stopped = true;
      cancelAnimationFrame(this.raf);
    };
    this.raf = requestAnimationFrame(loop);
    return this.stopLoopFn;
  }

  /**
   * Run the motion tracker (and nothing else) during the settle countdown, so its
   * reference image is already steady when the 30-second count begins.
   */
  startWarmup(): () => void {
    this.stopLoop();
    this.prevGray = null;
    this.motionEx.reset();
    let stopped = false;
    let last = -1;
    const minGap = 1000 / 15 - 4;
    const loop = () => {
      if (stopped) return;
      const now = performance.now();
      if (now - last >= minGap) {
        this.processFrame(0);
        last = now;
      }
      this.raf = requestAnimationFrame(loop);
    };
    this.stopLoopFn = () => {
      stopped = true;
      cancelAnimationFrame(this.raf);
    };
    this.raf = requestAnimationFrame(loop);
    return this.stopLoopFn;
  }

  stopLoop(): void {
    if (this.stopLoopFn) {
      this.stopLoopFn();
      this.stopLoopFn = null;
    }
    cancelAnimationFrame(this.raf);
  }
}

// ---------------------------------------------------------------------------
// Device motion (phone moved check)
// ---------------------------------------------------------------------------

export async function requestMotionPermission(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const DM = (window as unknown as { DeviceMotionEvent?: { requestPermission?: () => Promise<string> } })
    .DeviceMotionEvent;
  if (!DM) return false;
  if (typeof DM.requestPermission === 'function') {
    try {
      return (await DM.requestPermission()) === 'granted';
    } catch {
      return false;
    }
  }
  return true;
}

export class MotionRecorder {
  private samples: MotionSample[] = [];
  private t0 = 0;
  private active = false;
  private lastLive: { t: number; mag: number }[] = [];

  private handler = (e: DeviceMotionEvent) => {
    if (!this.active) return;
    let mag: number | null = null;
    const a = e.acceleration;
    if (a && a.x !== null && a.x !== undefined) {
      mag = Math.hypot(a.x ?? 0, a.y ?? 0, a.z ?? 0);
    } else if (e.accelerationIncludingGravity) {
      const g = e.accelerationIncludingGravity;
      const m = Math.hypot(g.x ?? 0, g.y ?? 0, g.z ?? 0);
      mag = Math.abs(m - 9.81);
    }
    if (mag === null || !Number.isFinite(mag)) return;
    const t = (performance.now() - this.t0) / 1000;
    if (t < 0) return;
    this.samples.push({ t, mag });
    if (this.samples.length > 6000) this.samples.splice(0, 2000);
    this.lastLive.push({ t, mag });
    if (this.lastLive.length > 40) this.lastLive.shift();
  };

  start(): void {
    if (this.active) return;
    this.samples = [];
    this.lastLive = [];
    this.t0 = performance.now();
    this.active = true;
    window.addEventListener('devicemotion', this.handler);
  }

  stop(): MotionSample[] {
    if (this.active) {
      this.active = false;
      window.removeEventListener('devicemotion', this.handler);
    }
    return this.samples.slice();
  }

  /** True if the accelerometer variance over the last ~0.5 s is above threshold. */
  isMoving(live = false): boolean {
    const arr = live ? this.lastLive : this.samples;
    if (arr.length < 4) return false;
    const last = arr[arr.length - 1].t;
    const recent = arr.filter((s) => s.t >= last - 0.5);
    if (recent.length < 3) return false;
    let m = 0;
    for (const s of recent) m += s.mag;
    m /= recent.length;
    let v = 0;
    for (const s of recent) v += (s.mag - m) * (s.mag - m);
    v /= recent.length - 1;
    return v > 1.5;
  }

  sampleCount(): number {
    return this.samples.length;
  }
}
