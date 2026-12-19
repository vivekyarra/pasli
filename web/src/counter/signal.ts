/**
 * Deterministic modelled capture generator.
 *
 * Used ONLY for (a) unit tests, (b) the validation harness's modelled
 * paced-breathing runs, and (c) the clearly-labelled practice signal that lets a
 * judge see the full flow without a real baby. It is not a measurement and
 * every screen that uses it says so.
 */
import { GRID_COLS, GRID_ROWS, N_CELLS, type CaptureInput, type MotionSample } from './dsp';

export type Condition = 'bright' | 'dim' | 'razai' | 'shake' | 'cover' | 'rollover' | 'apnea';

export interface SignalOptions {
  rateBpm: number;
  condition?: Condition;
  seconds?: number;
  fps?: number;
  variant?: number;
  /** optional override so the runtime practice can inject a live rate */
  label?: string;
}

export function mulberry32(variant: number): () => number {
  let a = variant >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rng: () => number): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

interface ConditionParams {
  amp: number;
  noise: number;
  drift: number;
  brightness: number;
  baseDiff: number;
}

const PARAMS: Record<Condition, ConditionParams> = {
  bright: { amp: 5.5, noise: 1.1, drift: 1.2, brightness: 112, baseDiff: 1.4 },
  dim: { amp: 4.2, noise: 2.0, drift: 2.2, brightness: 46, baseDiff: 1.8 },
  razai: { amp: 1.9, noise: 1.9, drift: 3.0, brightness: 88, baseDiff: 1.2 },
  shake: { amp: 5.0, noise: 1.2, drift: 1.5, brightness: 100, baseDiff: 1.5 },
  cover: { amp: 0.0, noise: 0.6, drift: 0.4, brightness: 6, baseDiff: 0.2 },
  rollover: { amp: 4.8, noise: 1.4, drift: 1.6, brightness: 95, baseDiff: 1.5 },
  apnea: { amp: 0.0, noise: 1.4, drift: 1.2, brightness: 100, baseDiff: 1.4 },
};

/**
 * Generate cell mean intensities for a sleeping chest under a blanket.
 * Each cell sees the same breath with its own gain, phase offset, noise and
 * slow drift; some cells are anti-correlated (sign alignment must flip them).
 */
export function generateSignalCapture(opts: SignalOptions): CaptureInput & { label: string } {
  const fps = opts.fps ?? 15;
  const seconds = opts.seconds ?? 30;
  const condition = opts.condition ?? 'bright';
  const p = PARAMS[condition];
  const rng = mulberry32(opts.variant ?? 1);
  const nFrames = Math.round(seconds * fps) + 1;
  const f = opts.rateBpm / 60;

  const gain = new Float64Array(N_CELLS);
  const phase = new Float64Array(N_CELLS);
  const noiseScale = new Float64Array(N_CELLS);
  const driftPhase = new Float64Array(N_CELLS);
  const driftFreq = new Float64Array(N_CELLS);
  const baseline = new Float64Array(N_CELLS);
  const spatial = new Float64Array(N_CELLS);

  for (let c = 0; c < N_CELLS; c++) {
    const col = c % GRID_COLS;
    const row = Math.floor(c / GRID_COLS);
    // Chest region: center columns & rows carry a stronger breath; edges less.
    const cx = (col - (GRID_COLS - 1) / 2) / (GRID_COLS / 2);
    const cy = (row - (GRID_ROWS - 1) / 2) / (GRID_ROWS / 2);
    const centre = Math.exp(-(cx * cx * 0.9 + cy * cy * 1.1));
    const sign = rng() < 0.22 ? -1 : 1;
    gain[c] = sign * (0.35 + 0.95 * centre) * (0.7 + 0.6 * rng());
    phase[c] = (rng() - 0.5) * 0.5;
    noiseScale[c] = 0.75 + 0.5 * rng();
    driftPhase[c] = rng() * Math.PI * 2;
    driftFreq[c] = 0.03 + 0.08 * rng();
    baseline[c] = 96 + 22 * (rng() - 0.5) - 18 * (1 - centre);
    spatial[c] = 1 + 0.08 * (rng() - 0.5);
  }

  const timestamps: number[] = [];
  const cells: Float32Array[] = [];
  const brightness: number[] = [];
  const frameDiff: number[] = [];
  const motion: MotionSample[] = [];

  const rollStart = Math.floor(nFrames * 0.32);
  const rollEnd = Math.floor(nFrames * 0.66);
  const shakeStart = Math.floor(nFrames * 0.25);
  const shakeEnd = Math.floor(nFrames * 0.5);
  let prevRaw: Float64Array | null = null;

  for (let i = 0; i < nFrames; i++) {
    const t = i / fps;
    timestamps.push(t);
    const arr = new Float32Array(N_CELLS);
    const rollover = condition === 'rollover' && i >= rollStart && i < rollEnd;
    const shaking = condition === 'shake' && i >= shakeStart && i < shakeEnd;
    // Slow global intensity wobble (not breathing): tests detrending.
    const wobble = Math.sin(2 * Math.PI * 0.07 * t) * 1.5;
    for (let c = 0; c < N_CELLS; c++) {
      const breath =
        p.amp *
        gain[c] *
        (Math.sin(2 * Math.PI * f * t + phase[c]) + 0.14 * Math.sin(4 * Math.PI * f * t + phase[c] * 0.5));
      const drift = p.drift * Math.sin(2 * Math.PI * driftFreq[c] * t + driftPhase[c]);
      let v = baseline[c] + wobble + breath + drift + gaussian(rng) * p.noise * noiseScale[c];
      if (rollover) {
        // A rollover shifts the whole scene: different spatial pattern, extra jitter.
        v = 70 + 40 * spatial[c] * Math.sin(c * 0.37 + 1.3) + gaussian(rng) * 5 * noiseScale[c];
      }
      if (shaking) {
        v += Math.sin(2 * Math.PI * (2.7 * t + c * 0.01)) * 9 + gaussian(rng) * 2;
      }
      arr[c] = Math.min(255, Math.max(0, v));
    }
    cells.push(arr);

    let diff = 0;
    if (prevRaw) {
      for (let c = 0; c < N_CELLS; c++) diff += Math.abs(arr[c] - prevRaw[c]);
      diff /= N_CELLS;
    }
    if (rollover) diff = 26 + rng() * 18;
    else if (shaking) diff = 11 + rng() * 8;
    else diff = Math.max(0, p.baseDiff + gaussian(rng) * 0.45);
    frameDiff.push(i === 0 ? 0 : diff);
    brightness.push(Math.max(0, p.brightness + gaussian(rng) * 1.2 - (shaking ? 2 : 0)));

    // Accelerometer magnitude with gravity removed.
    let mag = 0;
    if (condition === 'shake' && t >= 5 && t < 5 + 3.2) {
      mag = gaussian(rng) * 5.5 + Math.sin(t * 17) * 4;
    } else {
      mag = gaussian(rng) * 0.08;
    }
    motion.push({ t, mag });

    const copy = new Float64Array(N_CELLS);
    for (let c = 0; c < N_CELLS; c++) copy[c] = arr[c];
    prevRaw = copy;
  }

  return {
    label: opts.label ?? `${condition} ${opts.rateBpm} bpm`,
    timestamps,
    cells,
    brightness,
    frameDiff,
    motion,
  };
}

/** Subset of cells for the runtime practice; identical shape to the real capture. */
export function signalPracticeCapture(kind: 'normal' | 'fast' | 'unsure', variant = 7): CaptureInput & { label: string } {
  if (kind === 'normal') return generateSignalCapture({ rateBpm: 24, condition: 'bright', variant, label: 'practice-normal-24' });
  if (kind === 'fast') return generateSignalCapture({ rateBpm: 58, condition: 'bright', variant, label: 'practice-fast-58' });
  return generateSignalCapture({ rateBpm: 40, condition: 'apnea', variant, label: 'practice-unsure' });
}
