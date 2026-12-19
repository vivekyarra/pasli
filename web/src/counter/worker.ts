/// <reference lib="webworker" />
/**
 * Breath-counter Web Worker.
 *
 * Receives only 192 mean intensities per frame (plus brightness and frame
 * difference) from the main thread, and runs the full DSP + quality gate here
 * so the UI thread stays smooth at 15 fps.
 */
import { analyzeCapture, thresholdsFromConfig, type CaptureInput, type ChannelKind, type MotionSample } from './dsp';
import { CONFIG } from '../config';

const TH = thresholdsFromConfig(CONFIG);
const ctx = self as unknown as DedicatedWorkerGlobalScope;

let timestamps: number[] = [];
let cells: Float32Array[] = [];
let brightness: number[] = [];
let diffs: number[] = [];
let frameMeans: number[] = [];
let kind: ChannelKind = 'intensity';

function reset(): void {
  timestamps = [];
  cells = [];
  brightness = [];
  diffs = [];
  frameMeans = [];
}

function livePreview(): number[] {
  const n = cells.length;
  if (n < 8) return [];
  const take = Math.min(n, 150);
  const start = n - take;
  const nCells = cells[0].length;
  // Flicker-normalised, mean-removed series per cell; show the most active one.
  let best: Float64Array | null = null;
  let bestVar = -1;
  for (let c = 0; c < nCells; c += 1) {
    const ser = new Float64Array(take);
    let m = 0;
    for (let i = 0; i < take; i++) {
      const v = kind === 'intensity' ? cells[start + i][c] / Math.max(1e-6, frameMeans[start + i]) : cells[start + i][c];
      ser[i] = v;
      m += v;
    }
    m /= take;
    let va = 0;
    for (let i = 0; i < take; i++) {
      ser[i] -= m;
      va += ser[i] * ser[i];
    }
    if (va > bestVar) {
      bestVar = va;
      best = ser;
    }
  }
  if (!best) return [];
  // light smoothing (3-tap) so sensor noise does not dominate the preview
  const raw: number[] = [];
  for (let i = 0; i < take; i++) {
    const a = best[Math.max(0, i - 1)];
    const b2 = best[i];
    const c2 = best[Math.min(take - 1, i + 1)];
    raw.push((a + b2 + c2) / 3);
  }
  let scale = 0;
  for (const v of raw) scale += v * v;
  scale = Math.sqrt(scale / raw.length) || 1;
  const target = 80;
  const out: number[] = [];
  if (raw.length <= target) {
    for (const v of raw) out.push(+(v / scale).toFixed(3));
  } else {
    const step = (raw.length - 1) / (target - 1);
    for (let k = 0; k < target; k++) out.push(+(raw[Math.round(k * step)] / scale).toFixed(3));
  }
  return out;
}

ctx.onmessage = (ev: MessageEvent) => {
  const msg = ev.data as
    | { type: 'start'; kind?: ChannelKind }
    | { type: 'frame'; ts: number; cells: Float32Array; brightness: number; diff: number }
    | { type: 'stop'; motion: MotionSample[] };

  if (msg.type === 'start') {
    reset();
    kind = msg.kind ?? 'intensity';
    return;
  }
  if (msg.type === 'frame') {
    timestamps.push(msg.ts);
    cells.push(msg.cells);
    brightness.push(msg.brightness);
    diffs.push(msg.diff);
    let sum = 0;
    for (let i = 0; i < msg.cells.length; i++) sum += msg.cells[i];
    frameMeans.push(sum / msg.cells.length);
    if (timestamps.length % 8 === 0) {
      ctx.postMessage({ type: 'live', waveform: livePreview() });
    }
    return;
  }
  if (msg.type === 'stop') {
    const input: CaptureInput = {
      kind,
      timestamps,
      cells,
      brightness,
      frameDiff: diffs,
      motion: msg.motion,
    };
    try {
      const result = analyzeCapture(input, TH);
      ctx.postMessage({ type: 'result', result });
    } catch (err) {
      ctx.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  }
};
