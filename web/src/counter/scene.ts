/**
 * Optical scene simulator (second validation tier).
 *
 * Unlike synthetic.ts, which writes a breathing sinusoid straight into the cell
 * intensities, this models what a camera actually sees: a textured blanket
 * (folds + weave) whose chest region shifts by a fraction of a pixel with each
 * breath, per-pixel sensor noise, 8-bit quantisation, and whole-frame brightness
 * changes from auto-exposure or a flickering lamp. The frames then go through
 * the same MotionExtractor the phone uses, and the whole-frame difference is
 * computed exactly as capture.ts does.
 *
 * It is still a simulation, not a recording of a person.
 */
import { GRID_COLS, GRID_ROWS, N_CELLS, type CaptureInput, type MotionSample } from './dsp';
import { mulberry32 } from './synthetic';
import { MotionExtractor } from './motion';

export interface SceneOptions {
  /** breaths per minute; 0 = no breathing motion at all */
  rateBpm: number;
  /** peak chest shift in pixels of the 160x120 analysis frame (2 = bare chest, 0.5 = light blanket, 0.15 = thick razai) */
  ampPx: number;
  /** per-pixel sensor noise sigma (intensity levels) */
  noise: number;
  /** texture contrast (intensity levels) */
  contrast: number;
  /** mean scene brightness 0..255 */
  mean: number;
  /** relative whole-frame brightness oscillation (0.02 = 2%) and its frequency */
  flickerAmp?: number;
  flickerHz?: number;
  /** slow breathing-rate wander, fraction of the rate */
  irregular?: number;
  seconds?: number;
  fps?: number;
  seed?: number;
  /** 'motion' (default) = what the phone runs; 'intensity' = the old per-cell brightness mean, kept for comparison */
  extractor?: 'motion' | 'intensity';
  /** internal: motion fit variant, for ablation */
  motionMode?: 'gain' | 'plain';
}

const W = 160;
const H = 120;

export function generateSceneCapture(o: SceneOptions): CaptureInput {
  const fps = o.fps ?? 15;
  const seconds = o.seconds ?? 30;
  const rng = mulberry32(o.seed ?? 1);
  const gauss = () => {
    let u = 0;
    let v = 0;
    while (u === 0) u = rng();
    while (v === 0) v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  const nFrames = Math.round(seconds * fps) + 1;

  // Texture and its vertical gradient, precomputed (sum of random plane waves).
  const comps = Array.from({ length: 14 }, (_, i) => ({
    kx: (rng() - 0.5) * (i < 6 ? 0.12 : 0.9),
    ky: (rng() - 0.5) * (i < 6 ? 0.12 : 0.9),
    ph: rng() * Math.PI * 2,
    a: (i < 6 ? 1 : 0.35) * (0.5 + rng()),
  }));
  const tex = new Float32Array(W * H);
  const dTdy = new Float32Array(W * H);
  const d2 = new Float32Array(W * H);
  const mask = new Float32Array(W * H);
  const cx = 80 + (rng() - 0.5) * 30;
  const cy = 60 + (rng() - 0.5) * 20;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let s = 0;
      let g = 0;
      let h = 0;
      for (const c of comps) {
        const arg = c.kx * x + c.ky * y + c.ph;
        s += c.a * Math.sin(arg);
        g += c.a * c.ky * Math.cos(arg);
        h -= c.a * c.ky * c.ky * Math.sin(arg);
      }
      const i = y * W + x;
      tex[i] = s;
      dTdy[i] = g;
      d2[i] = h;
      mask[i] = Math.exp(-(((x - cx) / 38) ** 2 + ((y - cy) / 28) ** 2));
    }
  }

  const timestamps: number[] = [];
  const cells: Float32Array[] = [];
  const brightness: number[] = [];
  const frameDiff: number[] = [];
  const motion: MotionSample[] = [];
  let prev: Float32Array | null = null;
  let phase = 0;
  const useMotion = (o.extractor ?? 'motion') === 'motion';
  const extractor = new MotionExtractor(W, H);
  if (o.motionMode) extractor.mode = o.motionMode;
  // The phone runs the tracker through the 3-second settle before the count starts.
  const warmup = useMotion ? Math.round(3 * fps) : 0;
  const cw = W / GRID_COLS;
  const ch = H / GRID_ROWS;
  const area = cw * ch;

  for (let n = -warmup; n < nFrames; n++) {
    const t = n / fps;
    const live = n >= 0;
    if (live) timestamps.push(t);
    const inst = (o.rateBpm / 60) * (1 + (o.irregular ?? 0) * Math.sin(2 * Math.PI * 0.07 * t));
    phase += (2 * Math.PI * inst) / fps;
    const d = o.rateBpm > 0 ? o.ampPx * Math.sin(phase) : 0;
    const gain = 1 + (o.flickerAmp ?? 0) * Math.sin(2 * Math.PI * (o.flickerHz ?? 0) * t);
    const gray = new Float32Array(W * H);
    const sums = new Float64Array(N_CELLS);
    let bright = 0;
    for (let y = 0; y < H; y++) {
      const gy = Math.min(GRID_ROWS - 1, Math.floor(y / ch));
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const s = d * mask[i];
        // second-order Taylor expansion of tex(x, y - s)
        const tv = tex[i] - s * dTdy[i] + 0.5 * s * s * d2[i];
        let v = (o.mean + o.contrast * tv) * gain + o.noise * gauss();
        v = Math.round(v < 0 ? 0 : v > 255 ? 255 : v);
        gray[i] = v;
        bright += v;
        sums[gy * GRID_COLS + Math.min(GRID_COLS - 1, Math.floor(x / cw))] += v;
      }
    }
    const c = new Float32Array(N_CELLS);
    for (let k = 0; k < N_CELLS; k++) c[k] = sums[k] / area;
    let diff = 0;
    if (prev) {
      for (let i = 0; i < gray.length; i++) diff += Math.abs(gray[i] - prev[i]);
      diff /= gray.length;
    }
    prev = gray;
    const channels = useMotion ? extractor.push(gray) : c;
    if (!live) continue;
    cells.push(channels);
    brightness.push(bright / (W * H));
    frameDiff.push(diff);
    motion.push({ t, mag: Math.abs(gauss()) * 0.03 });
  }
  return { kind: useMotion ? 'displacement' : 'intensity', timestamps, cells, brightness, frameDiff, motion };
}
