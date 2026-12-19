/**
 * Pasli breath-counting DSP.
 *
 * Pure, dependency-free signal processing shared by the Web Worker, the
 * validation harness and the unit tests. No LLM, no network, no video leaves
 * the device. See sections 5.2-5.4 of docs/BUILD_SPEC.md.
 *
 * Pipeline:
 *   frames (cell mean intensities, 16x12) -> divide by frame mean (flicker /
 *   auto-exposure rejection) -> resample to uniform 15 Hz
 *   -> detrend (2 s moving average) -> 4th-order Butterworth band-pass
 *   (0.25-1.6 Hz) forward-backward -> per-cell band concentration
 *   -> top 15% cells, sign-aligned, concentration-weighted average
 *   -> two independent rate estimates (spectrum peak + time-domain peaks)
 *   -> rule-based quality gate that refuses rather than guesses.
 */

export const GRID_COLS = 16;
export const GRID_ROWS = 12;
export const N_CELLS = GRID_COLS * GRID_ROWS;
export const ANALYSIS_FPS = 15;

/** 4th-order Butterworth band-pass (0.25-1.6 Hz, fs = 15 Hz), SOS form.
 *  Computed with scipy.signal.butter(4, [0.25, 1.6], btype="bandpass", fs=15, output="sos").
 *  Coefficients are baked in so the pipeline runs offline with fixed fs. */
export const BANDPASS_SOS: ReadonlyArray<readonly number[]> = [
  [0.003362815128682394, 0.006725630257364788, 0.003362815128682394, 1, -1.2355533451498797, 0.42288681073347806],
  [1, 2, 1, 1, -1.350547874136077, 0.7017566557965582],
  [1, -2, 1, 1, -1.78177095068502, 0.7986945199036479],
  [1, -2, 1, 1, -1.9288408084996265, 0.9400400549667131],
];

export type RefusalReason =
  | 'phone_moved'
  | 'too_dark'
  | 'baby_moved'
  | 'no_clear_breathing'
  | 'methods_disagree'
  | 'implausible'
  | 'not_enough_data';

export interface MotionSample {
  /** seconds since count start */
  t: number;
  /** acceleration magnitude with gravity removed, m/s^2 (linear acceleration) */
  mag: number;
}

export interface CaptureInput {
  /** frame timestamps in seconds since count start (non-decreasing) */
  timestamps: number[];
  /** per-frame cell mean intensities, row-major, GRID_ROWS x GRID_COLS, 0..255 */
  cells: Float32Array[];
  /** mean frame brightness 0..255 per frame */
  brightness: number[];
  /** mean absolute whole-frame difference vs previous frame, 0..255 per frame */
  frameDiff: number[];
  /** optional accelerometer samples */
  motion?: MotionSample[];
}

export interface Thresholds {
  fps: number;
  lowHz: number;
  highHz: number;
  detrendSeconds: number;
  padSeconds: number;
  topFraction: number;
  concentrationHalfWidthHz: number;
  phoneMoved: { accelVarianceThreshold: number; windowSeconds: number; totalMovedSeconds: number };
  tooDark: { meanBrightnessMin: number };
  babyMoved: {
    frameDiffThreshold: number;
    fractionMax: number;
    /** adaptive threshold = max(absMin, floorFactor * noiseFloor + floorOffset) */
    absMin?: number;
    floorFactor?: number;
    floorOffset?: number;
  };
  noClearBreathing: {
    bandConcentrationMin: number;
    phaseCoherenceMin: number;
  };
  methodsDisagree: { maxBpm: number };
  implausible: { minBpm: number; maxBpm: number };
}

export interface Diagnostics {
  frames: number;
  elapsedSec: number;
  meanBrightness: number;
  movedSeconds: number;
  motionAvailable: boolean;
  movedFraction: number;
  peakAgreement: number;
  phaseCoherence: number;
  topCellConcentration: number;
}

export interface AnalysisResult {
  status: 'ok' | 'refused';
  /** reported rate: mean of the two methods, nearest whole breath/min */
  rate: number | null;
  freqRate: number | null;
  timeRate: number | null;
  bandConcentration: number;
  peakAgreement: number;
  phaseCoherence: number;
  methodDiff: number | null;
  peakCount: number;
  reason: RefusalReason | null;
  diagnostics: Diagnostics;
  /** combined filtered signal (breaths), 15 Hz */
  waveform: number[];
  waveformHz: number;
  /** per-cell normalised band concentration, rows x cols, 0..1 (for heat overlay) */
  heatmap: number[];
  cellsUsed: number[];
  confidence: number;
  /** human-readable explanation of every gate check, for debugging/validation */
  checks: { name: string; passed: boolean; detail: string }[];
}

// ---------------------------------------------------------------------------
// Small numeric helpers
// ---------------------------------------------------------------------------

export function mean(x: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < x.length; i++) s += x[i];
  return x.length ? s / x.length : 0;
}

export function std(x: ArrayLike<number>): number {
  const m = mean(x);
  let s = 0;
  for (let i = 0; i < x.length; i++) {
    const d = x[i] - m;
    s += d * d;
  }
  return x.length > 1 ? Math.sqrt(s / (x.length - 1)) : 0;
}

/** Linearly resample one series from irregular timestamps to a uniform grid. */
export function resampleToUniform(t: number[], y: ArrayLike<number>, fps: number, duration?: number): Float64Array {
  if (t.length === 0) return new Float64Array(0);
  const dur = duration ?? t[t.length - 1] - t[0];
  const n = Math.max(1, Math.round(dur * fps) + 1);
  const out = new Float64Array(n);
  const t0 = t[0];
  let j = 0;
  for (let k = 0; k < n; k++) {
    const target = t0 + k / fps;
    while (j < t.length - 2 && t[j + 1] < target) j++;
    if (target <= t[0]) {
      out[k] = y[0];
    } else if (target >= t[t.length - 1]) {
      out[k] = y[y.length - 1];
    } else {
      const t0j = t[j];
      const t1j = t[j + 1];
      const span = t1j - t0j || 1e-9;
      const a = (target - t0j) / span;
      out[k] = y[j] + (y[j + 1] - y[j]) * Math.min(1, Math.max(0, a));
    }
  }
  return out;
}

/** Subtract a centred moving average of `win` samples (edge-shrinking window). */
export function detrend(x: Float64Array, win: number): Float64Array {
  const n = x.length;
  const out = new Float64Array(n);
  if (n === 0) return out;
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + x[i];
  const half = Math.floor(win / 2);
  for (let i = 0; i < n; i++) {
    const lo = Math.max(0, i - half);
    const hi = Math.min(n, i + half + 1);
    out[i] = x[i] - (prefix[hi] - prefix[lo]) / (hi - lo);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Butterworth band-pass (SOS, forward-backward)
// ---------------------------------------------------------------------------

/** Cascade of second-order sections, direct form II transposed. */
export function sosfilt(sos: ReadonlyArray<readonly number[]>, x: Float64Array): Float64Array {
  const n = x.length;
  let buf = Float64Array.from(x);
  for (const s of sos) {
    const [b0, b1, b2, a0, a1, a2] = s;
    const inv = 1 / a0;
    const B0 = b0 * inv, B1 = b1 * inv, B2 = b2 * inv, A1 = a1 * inv, A2 = a2 * inv;
    const out = new Float64Array(n);
    let z1 = 0;
    let z2 = 0;
    for (let i = 0; i < n; i++) {
      const input = buf[i];
      const y = B0 * input + z1;
      z1 = B1 * input - A1 * y + z2;
      z2 = B2 * input - A2 * y;
      out[i] = y;
    }
    buf = out;
  }
  return buf;
}

/** Odd-reflection extension at both ends (matches scipy's default padtype). */
function oddReflect(x: Float64Array, pad: number): Float64Array {
  const n = x.length;
  const p = Math.min(pad, n - 1);
  const ext = new Float64Array(n + 2 * p);
  for (let i = 0; i < p; i++) {
    ext[i] = 2 * x[0] - x[p - i];
    ext[n + p + i] = 2 * x[n - 1] - x[n - 2 - i];
  }
  ext.set(x, p);
  return ext;
}

/** Zero-phase forward-backward SOS filtering. */
export function filtfilt(sos: ReadonlyArray<readonly number[]>, x: Float64Array, padlen?: number): Float64Array {
  const n = x.length;
  if (n === 0) return new Float64Array(0);
  if (n < 9) return Float64Array.from(x);
  const pad = padlen ?? 3 * (2 * sos.length + 1);
  const p = Math.min(pad, n - 1);
  const ext = oddReflect(x, p);
  const fwd = sosfilt(sos, ext);
  fwd.reverse();
  const bwd = sosfilt(sos, fwd);
  bwd.reverse();
  return bwd.slice(p, p + n);
}

// ---------------------------------------------------------------------------
// FFT and spectra
// ---------------------------------------------------------------------------

export function nextPow2(n: number): number {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

/** In-place iterative radix-2 FFT. */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i]; re[i] = re[j]; re[j] = tr;
      const ti = im[i]; im[i] = im[j]; im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < half; k++) {
        const a = i + k;
        const b = a + half;
        const vr = re[b] * cr - im[b] * ci;
        const vi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - vr;
        im[b] = im[a] - vi;
        re[a] += vr;
        im[a] += vi;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

export interface Spectrum {
  power: Float64Array;
  binHz: number;
  nfft: number;
}

/** Hann-windowed power spectrum, zero-padded to the next power of two. */
export function powerSpectrum(x: ArrayLike<number>): Spectrum {
  const n = x.length;
  const nfft = nextPow2(Math.max(2, n));
  const re = new Float64Array(nfft);
  const im = new Float64Array(nfft);
  const m = mean(x);
  const denom = Math.max(1, n - 1);
  for (let i = 0; i < n; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / denom);
    re[i] = ((x[i] as number) - m) * w;
  }
  fft(re, im);
  const half = nfft / 2 + 1;
  const power = new Float64Array(half);
  for (let k = 0; k < half; k++) power[k] = re[k] * re[k] + im[k] * im[k];
  return { power, binHz: 0, nfft };
}

/** Single-bin DFT at an arbitrary frequency (used for cross-cell phase coherence). */
export function dftAt(x: ArrayLike<number>, freqHz: number, fs: number): { re: number; im: number } {
  let re = 0;
  let im = 0;
  const w = (2 * Math.PI * freqHz) / fs;
  for (let i = 0; i < x.length; i++) {
    const a = w * i;
    re += x[i] * Math.cos(a);
    im -= x[i] * Math.sin(a);
  }
  return { re, im };
}

export interface BandPeak {
  concentration: number;
  peakHz: number;
  peakBin: number;
  bandPower: number;
}

/**
 * Band concentration: the share of in-band power (lowHz..highHz) that sits
 * within +-halfWidthHz of the strongest peak. Also returns the peak frequency
 * refined by parabolic interpolation on the log power spectrum.
 */
export function bandConcentration(
  spec: Spectrum,
  fs: number,
  lowHz: number,
  highHz: number,
  halfWidthHz: number,
): BandPeak {
  const { power, nfft } = spec;
  const binHz = fs / nfft;
  const kLo = Math.max(1, Math.ceil(lowHz / binHz));
  const kHi = Math.min(power.length - 2, Math.floor(highHz / binHz));
  let total = 0;
  let peakBin = kLo;
  let peakP = -1;
  for (let k = kLo; k <= kHi; k++) {
    total += power[k];
    if (power[k] > peakP) {
      peakP = power[k];
      peakBin = k;
    }
  }
  const halfBins = halfWidthHz / binHz;
  let within = 0;
  for (let k = kLo; k <= kHi; k++) {
    if (Math.abs(k - peakBin) <= halfBins) within += power[k];
  }
  const concentration = total > 0 ? within / total : 0;

  // Parabolic interpolation on log power for sub-bin peak frequency.
  let peakBinRefined = peakBin;
  if (peakBin > kLo && peakBin < kHi) {
    const eps = 1e-12;
    const l = Math.log(power[peakBin - 1] + eps);
    const c = Math.log(power[peakBin] + eps);
    const r = Math.log(power[peakBin + 1] + eps);
    const denom = l - 2 * c + r;
    if (Math.abs(denom) > 1e-12) {
      const delta = Math.max(-0.5, Math.min(0.5, 0.5 * ((l - r) / denom)));
      peakBinRefined = peakBin + delta;
    }
  }
  return { concentration, peakHz: peakBinRefined * binHz, peakBin, bandPower: total };
}

// ---------------------------------------------------------------------------
// Time-domain peaks
// ---------------------------------------------------------------------------

export interface Peak {
  index: number;
  height: number;
  prominence: number;
}

/**
 * Local maxima with prominence >= prominenceFactor * std, enforcing a minimum
 * spacing by keeping the tallest peaks first.
 */
export function findPeaks(x: ArrayLike<number>, fs: number, minSpacingSec: number, prominenceFactor: number): Peak[] {
  const n = x.length;
  if (n < 3) return [];
  const sd = std(x);
  if (sd <= 0) return [];
  const candidates: Peak[] = [];
  for (let i = 1; i < n - 1; i++) {
    if (x[i] > x[i - 1] && x[i] >= x[i + 1]) {
      let leftBase = x[i];
      for (let j = i - 1; j >= 0; j--) {
        if (x[j] < leftBase) leftBase = x[j];
        if (x[j] > x[i]) break;
      }
      let rightBase = x[i];
      for (let j = i + 1; j < n; j++) {
        if (x[j] < rightBase) rightBase = x[j];
        if (x[j] > x[i]) break;
      }
      const prominence = x[i] - Math.max(leftBase, rightBase);
      if (prominence >= prominenceFactor * sd) {
        candidates.push({ index: i, height: x[i], prominence });
      }
    }
  }
  candidates.sort((a, b) => b.height - a.height || b.prominence - a.prominence);
  const minDist = Math.max(1, Math.round(minSpacingSec * fs));
  const accepted: Peak[] = [];
  for (const c of candidates) {
    if (accepted.every((p) => Math.abs(p.index - c.index) >= minDist)) accepted.push(c);
  }
  accepted.sort((a, b) => a.index - b.index);
  return accepted;
}

export function timeDomainRate(x: ArrayLike<number>, fs: number): { rate: number | null; peaks: Peak[] } {
  const peaks = findPeaks(x, fs, 0.5, 0.4);
  if (peaks.length < 4) return { rate: null, peaks };
  const spanSec = (peaks[peaks.length - 1].index - peaks[0].index) / fs;
  if (spanSec <= 0) return { rate: null, peaks };
  return { rate: ((peaks.length - 1) / spanSec) * 60, peaks };
}

/** Frequency-domain rate: strongest in-band spectral peak, parabolic refinement. */
export function frequencyDomainRate(
  x: ArrayLike<number>,
  fs: number,
  lowHz: number,
  highHz: number,
  halfWidthHz: number,
): { rate: number | null; band: BandPeak } {
  const spec = powerSpectrum(x);
  const band = bandConcentration(spec, fs, lowHz, highHz, halfWidthHz);
  if (band.bandPower <= 0) return { rate: null, band };
  return { rate: band.peakHz * 60, band };
}

// ---------------------------------------------------------------------------
// Motion / brightness gates
// ---------------------------------------------------------------------------

/** Accelerometer variance in sliding windows; returns total seconds flagged as moved. */
export function movedSeconds(
  motion: MotionSample[],
  varianceThreshold: number,
  windowSeconds: number,
): number {
  if (!motion.length) return 0;
  let moved = 0;
  const tEnd = motion[motion.length - 1].t;
  for (let start = 0; start < tEnd; start += windowSeconds) {
    const end = start + windowSeconds;
    const vals: number[] = [];
    for (const m of motion) {
      if (m.t >= start && m.t < end) vals.push(m.mag);
    }
    if (vals.length < 2) continue;
    const m = mean(vals);
    let v = 0;
    for (const val of vals) v += (val - m) * (val - m);
    v /= vals.length - 1;
    if (v > varianceThreshold) moved += windowSeconds;
  }
  return moved;
}

/** Whole-frame motion threshold relative to the recording's own noise floor. */
export function adaptiveDiffThreshold(
  frameDiff: ArrayLike<number>,
  cfg: { frameDiffThreshold: number; absMin?: number; floorFactor?: number; floorOffset?: number },
): number {
  if (cfg.floorFactor === undefined) return cfg.frameDiffThreshold;
  const vals: number[] = [];
  for (let i = 1; i < frameDiff.length; i++) vals.push(frameDiff[i]);
  if (vals.length < 5) return cfg.frameDiffThreshold;
  vals.sort((a, b) => a - b);
  const floor = vals[Math.floor(vals.length * 0.2)];
  return Math.max(cfg.absMin ?? 3, cfg.floorFactor * floor + (cfg.floorOffset ?? 1.5));
}

// ---------------------------------------------------------------------------
// Full analysis
// ---------------------------------------------------------------------------

export const REASON_ORDER: RefusalReason[] = [
  'phone_moved',
  'too_dark',
  'baby_moved',
  'no_clear_breathing',
  'methods_disagree',
  'implausible',
];

export function expectedSamples(seconds: number, fps: number): number {
  return Math.round(seconds * fps) + 1;
}

export function analyzeCapture(input: CaptureInput, th: Thresholds): AnalysisResult {
  const fs = th.fps;
  const nCells = N_CELLS;
  const frames = input.timestamps.length;
  const elapsedSec = frames > 0 ? input.timestamps[frames - 1] - input.timestamps[0] : 0;
  const emptyChecks = (reason: RefusalReason, detail: string) => [
    { name: 'data', passed: false, detail },
    ...REASON_ORDER.filter((r) => r !== reason).map((r) => ({ name: r, passed: true, detail: 'not evaluated' })),
  ];

  if (frames < 30 || elapsedSec < 5 || input.cells.length < frames) {
    return {
      status: 'refused',
      rate: null,
      freqRate: null,
      timeRate: null,
      bandConcentration: 0,
      peakAgreement: 0,
      phaseCoherence: 0,
      methodDiff: null,
      peakCount: 0,
      reason: 'not_enough_data',
      diagnostics: {
        frames,
        elapsedSec,
        meanBrightness: mean(input.brightness),
        movedSeconds: 0,
        motionAvailable: false,
        movedFraction: 0,
        peakAgreement: 0,
        phaseCoherence: 0,
        topCellConcentration: 0,
      },
      waveform: [],
      waveformHz: fs,
      heatmap: new Array(nCells).fill(0),
      cellsUsed: [],
      confidence: 0,
      checks: emptyChecks('not_enough_data', 'recording too short'),
    };
  }

  const timestamps = input.timestamps;
  const cellFrames = input.cells;

  // 1. Resample every cell to a uniform 15 Hz grid.
  //    Common-mode rejection first: every cell is divided by that frame's mean
  //    intensity. Auto-exposure hunting, a flickering bulb or the torch dimming
  //    change the whole frame together and would otherwise be counted as
  //    breathing; a chest moving under a blanket changes cells differently.
  const nS = expectedSamples(elapsedSec, fs);
  const frameMean = new Float64Array(frames);
  let overallMean = 0;
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    const row = cellFrames[f];
    for (let c = 0; c < nCells; c++) sum += row[c];
    frameMean[f] = sum / nCells;
    overallMean += frameMean[f];
  }
  overallMean = overallMean / frames || 1;
  const uniform: Float64Array[] = new Array(nCells);
  for (let c = 0; c < nCells; c++) {
    const series = new Float64Array(frames);
    for (let f = 0; f < frames; f++) series[f] = (cellFrames[f][c] * overallMean) / Math.max(1e-6, frameMean[f]);
    uniform[c] = resampleToUniform(timestamps, series, fs, elapsedSec);
  }

  // 2. Detrend + zero-phase Butterworth band-pass per cell.
  const detrendWin = Math.max(3, Math.round(th.detrendSeconds * fs));
  const padlen = Math.max(3, Math.round(th.padSeconds * fs));
  const filtered: Float64Array[] = new Array(nCells);
  const concentrations = new Float64Array(nCells);
  const cellPeaks = new Float64Array(nCells);
  for (let c = 0; c < nCells; c++) {
    const d = detrend(uniform[c], detrendWin);
    const f = filtfilt(BANDPASS_SOS, d, padlen);
    filtered[c] = f;
    const spec = powerSpectrum(f);
    const band = bandConcentration(spec, fs, th.lowHz, th.highHz, th.concentrationHalfWidthHz);
    concentrations[c] = band.concentration;
    cellPeaks[c] = band.peakHz;
  }

  // 3. Top 15% cells by band concentration, sign-aligned, weighted average.
  const order = Array.from({ length: nCells }, (_, i) => i).sort((a, b) => concentrations[b] - concentrations[a]);
  const topK = Math.max(1, Math.round(th.topFraction * nCells));
  const selected = order.slice(0, topK);
  const ref = filtered[selected[0]];
  let refEnergy = 0;
  for (let i = 0; i < nS; i++) refEnergy += ref[i] * ref[i];
  refEnergy = refEnergy || 1e-12;

  const combined = new Float64Array(nS);
  let weightSum = 0;
  const used: number[] = [];
  const signs = new Map<number, number>();
  for (const c of selected) {
    const f = filtered[c];
    let dot = 0;
    let energy = 0;
    for (let i = 0; i < nS; i++) {
      dot += f[i] * ref[i];
      energy += f[i] * f[i];
    }
    energy = energy || 1e-12;
    const corr = dot / Math.sqrt(energy * refEnergy);
    const sign = corr < 0 ? -1 : 1;
    signs.set(c, sign);
    const w = Math.max(1e-6, concentrations[c]);
    const norm = Math.sqrt(energy / nS);
    for (let i = 0; i < nS; i++) combined[i] += (w * sign * f[i]) / norm;
    weightSum += w;
    used.push(c);
  }
  if (weightSum > 0) for (let i = 0; i < nS; i++) combined[i] /= weightSum;

  // 4. Two independent rate methods on the combined signal.
  const freq = frequencyDomainRate(combined, fs, th.lowHz, th.highHz, th.concentrationHalfWidthHz);
  const time = timeDomainRate(combined, fs);
  const freqRate = freq.rate;
  const timeRate = time.rate;
  const combinedConc = freq.band.concentration;
  const methodDiff = freqRate !== null && timeRate !== null ? Math.abs(freqRate - timeRate) : null;
  const meanRate = freqRate !== null && timeRate !== null ? (freqRate + timeRate) / 2 : null;

  // Cross-cell coherence at the combined peak frequency. Real breathing puts
  // every cell in phase (after sign alignment) at f0; selecting the top 15% of
  // pure-noise cells by concentration can otherwise manufacture a spurious
  // averaged peak. Coherence is |sum w * e^{i(phase - ref)}| / sum w.
  const f0 = freq.band.peakHz;
  const refPhase = dftAt(ref, f0, fs);
  let agreeW = 0;
  let allW = 0;
  let cohRe = 0;
  for (const c of selected) {
    const w = Math.max(1e-6, concentrations[c]);
    allW += w;
    if (Math.abs(cellPeaks[c] - f0) <= 0.1) agreeW += w;
    const x = dftAt(filtered[c], f0, fs);
    const denom = Math.hypot(x.re, x.im) * Math.hypot(refPhase.re, refPhase.im);
    const cosDelta = denom > 1e-12 ? (x.re * refPhase.re + x.im * refPhase.im) / denom : 0;
    const sign = signs.get(c) ?? 1;
    cohRe += w * sign * cosDelta;
  }
  const peakAgreement = allW > 0 ? agreeW / allW : 0;
  const phaseCoherence = allW > 0 ? cohRe / allW : 0;

  // 5. Quality gates.
  const brightness = mean(input.brightness);
  // Adaptive whole-frame motion threshold: sensor noise alone produces a steady
  // frame-to-frame difference (large in a dark room at high ISO), so "moved" is
  // judged relative to this recording's own noise floor (20th percentile).
  const diffTh = adaptiveDiffThreshold(input.frameDiff, th.babyMoved);
  let movedFrames = 0;
  for (const d of input.frameDiff) if (d > diffTh) movedFrames++;
  const movedFraction = input.frameDiff.length ? movedFrames / input.frameDiff.length : 0;
  const motionAvailable = !!input.motion && input.motion.length >= 4;
  const movedSec = motionAvailable
    ? movedSeconds(input.motion!, th.phoneMoved.accelVarianceThreshold, th.phoneMoved.windowSeconds)
    : 0;

  const checks: { name: string; passed: boolean; detail: string }[] = [
    {
      name: 'phone_moved',
      passed: !(movedSec > th.phoneMoved.totalMovedSeconds),
      detail: motionAvailable
        ? `${movedSec.toFixed(1)}s moved (limit ${th.phoneMoved.totalMovedSeconds}s)`
        : 'motion sensor unavailable, skipped',
    },
    {
      name: 'too_dark',
      passed: !(brightness < th.tooDark.meanBrightnessMin),
      detail: `brightness ${brightness.toFixed(1)} (min ${th.tooDark.meanBrightnessMin})`,
    },
    {
      name: 'baby_moved',
      passed: !(movedFraction > th.babyMoved.fractionMax),
      detail: `${(movedFraction * 100).toFixed(1)}% frames changed above ${diffTh.toFixed(1)} (max ${th.babyMoved.fractionMax * 100}%)`,
    },
    {
      name: 'no_clear_breathing',
      passed:
        !(combinedConc < th.noClearBreathing.bandConcentrationMin) &&
        !(phaseCoherence < th.noClearBreathing.phaseCoherenceMin),
      detail: `band concentration ${combinedConc.toFixed(3)} (min ${th.noClearBreathing.bandConcentrationMin}), cell phase coherence ${phaseCoherence.toFixed(2)} (min ${th.noClearBreathing.phaseCoherenceMin}), peak agreement ${(peakAgreement * 100).toFixed(0)}%`,
    },
    {
      name: 'methods_disagree',
      passed: methodDiff !== null && methodDiff <= th.methodsDisagree.maxBpm,
      detail:
        freqRate !== null && timeRate !== null && methodDiff !== null
          ? `freq ${freqRate.toFixed(1)} vs time ${timeRate.toFixed(1)} bpm, diff ${methodDiff.toFixed(1)}`
          : `insufficient peaks (${time.peaks.length}) or no spectral peak`,
    },
    {
      name: 'implausible',
      passed: meanRate !== null && meanRate >= th.implausible.minBpm && meanRate <= th.implausible.maxBpm,
      detail: meanRate !== null ? `${meanRate.toFixed(1)} bpm (range ${th.implausible.minBpm}-${th.implausible.maxBpm})` : 'no rate',
    },
  ];

  let reason: RefusalReason | null = null;
  for (const name of REASON_ORDER) {
    const chk = checks.find((c) => c.name === name);
    if (chk && !chk.passed) {
      reason = name;
      break;
    }
  }

  // Heatmap normalised to its own max so the overlay is readable at any scale.
  const maxConc = Math.max(...concentrations, 1e-9);
  // Heat overlay: cell band concentration weighted by band-passed motion strength,
  // so the blanket lights up where the breathing movement actually was.
  const cellRms = new Float64Array(nCells);
  let maxRms = 1e-9;
  for (let c = 0; c < nCells; c++) {
    const f = filtered[c];
    let e = 0;
    for (let i = 0; i < f.length; i++) e += f[i] * f[i];
    cellRms[c] = Math.sqrt(e / Math.max(1, f.length));
    if (cellRms[c] > maxRms) maxRms = cellRms[c];
  }
  const heatmap: number[] = [];
  for (let c = 0; c < nCells; c++) {
    const conc = Math.pow(concentrations[c] / maxConc, 1.1);
    const amp = Math.pow(cellRms[c] / maxRms, 1.35);
    heatmap.push(Math.min(1, Math.max(0, Math.pow(Math.max(0, conc * amp), 0.8))));
  }

  const diffPenalty = methodDiff !== null ? Math.min(1, methodDiff / th.methodsDisagree.maxBpm) : 1;
  const confidence =
    reason === 'implausible' || reason === 'methods_disagree'
      ? Math.max(0, Math.min(1, combinedConc / 0.6) * (1 - 0.5 * diffPenalty))
      : Math.max(0, Math.min(1, combinedConc / 0.6)) * (1 - 0.25 * diffPenalty);

  const accepted = reason === null && meanRate !== null;
  return {
    status: accepted ? 'ok' : 'refused',
    rate: accepted ? Math.round(meanRate!) : null,
    freqRate: freqRate !== null ? +freqRate.toFixed(2) : null,
    timeRate: timeRate !== null ? +timeRate.toFixed(2) : null,
    bandConcentration: +combinedConc.toFixed(4),
    peakAgreement: +peakAgreement.toFixed(3),
    phaseCoherence: +phaseCoherence.toFixed(3),
    methodDiff: methodDiff !== null ? +methodDiff.toFixed(2) : null,
    peakCount: time.peaks.length,
    reason,
    diagnostics: {
      frames,
      elapsedSec: +elapsedSec.toFixed(2),
      meanBrightness: +brightness.toFixed(2),
      movedSeconds: +movedSec.toFixed(2),
      motionAvailable,
      movedFraction: +movedFraction.toFixed(3),
      peakAgreement: +peakAgreement.toFixed(3),
      phaseCoherence: +phaseCoherence.toFixed(3),
      topCellConcentration: +concentrations[selected[0]].toFixed(3),
    },
    waveform: Array.from(combined, (v) => +v.toFixed(5)),
    waveformHz: fs,
    heatmap,
    cellsUsed: used,
    confidence: +confidence.toFixed(3),
    checks,
  };
}

/** Build thresholds from the app's central config object. */
export function thresholdsFromConfig(cfg: {
  capture: { fps: number };
  filter: { lowHz: number; highHz: number; detrendSeconds: number; padSeconds: number };
  cells: { topFraction: number; concentrationHalfWidthHz: number };
  quality: Omit<Thresholds, 'fps' | 'lowHz' | 'highHz' | 'detrendSeconds' | 'padSeconds' | 'topFraction' | 'concentrationHalfWidthHz'>;
}): Thresholds {
  return {
    fps: cfg.capture.fps,
    ...cfg.filter,
    ...cfg.cells,
    ...cfg.quality,
  };
}

/** Downsample a waveform to at most `maxPoints` (for storage/transport). */
export function decimate(series: number[], maxPoints: number): number[] {
  if (series.length <= maxPoints) return series.slice();
  const out: number[] = [];
  const step = (series.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i++) out.push(series[Math.round(i * step)]);
  return out;
}
