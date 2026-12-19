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
  if (n < 12) return [];
  const take = Math.min(n, 150);
  const start = n - take;
  const nCells = cells[0].length;
  const smooth = (src: Float64Array, half: number): Float64Array => {
    const out = new Float64Array(src.length);
    for (let i = 0; i < src.length; i++) {
      let acc = 0;
      let wsum = 0;
      for (let k = -half; k <= half; k++) {
        const j = i + k;
        if (j < 0 || j >= src.length) continue;
        const w = half + 1 - Math.abs(k);
        acc += w * src[j];
        wsum += w;
      }
      out[i] = acc / wsum;
    }
    return out;
  };
  // Show the channel with the most smooth (breath-like) movement. Each series is
  // normalised for brightness, eased with a short triangular window so single
  // frames do not show as steps, and has its slow drift removed.
  let best: Float64Array | null = null;
  let bestVar = -1;
  for (let c = 0; c < nCells; c++) {
    const raw = new Float64Array(take);
    for (let i = 0; i < take; i++) {
      raw[i] = kind === 'intensity' ? cells[start + i][c] / Math.max(1e-6, frameMeans[start + i]) : cells[start + i][c];
    }
    const eased = smooth(raw, 4);
    const drift = smooth(eased, 22);
    let va = 0;
    for (let i = 0; i < take; i++) {
      eased[i] -= drift[i];
      va += eased[i] * eased[i];
    }
    if (va > bestVar) {
      bestVar = va;
      best = eased;
    }
  }
  if (!best) return [];
  let scale = 0;
  for (let i = 0; i < take; i++) scale += best[i] * best[i];
  scale = Math.sqrt(scale / take) || 1;
  const target = 80;
  const out: number[] = [];
  if (take <= target) {
    for (let i = 0; i < take; i++) out.push(+(best[i] / scale).toFixed(3));
  } else {
    const step = (take - 1) / (target - 1);
    for (let k = 0; k < target; k++) out.push(+(best[Math.round(k * step)] / scale).toFixed(3));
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
