/**
 * Tap-along fallback (spec section 5.5).
 *
 * The parent taps the screen each time the tummy rises. The rate is taken
 * from the median interval over at least 8 taps; inconsistent tapping is
 * rejected. This follows the published RRate app's manual-counting method
 * (credited in the README).
 */

export interface TapConfig {
  minTaps: number;
  minDurationSeconds: number;
  maxConsistencyCv: number;
  minBpm: number;
  maxBpm: number;
}

export type TapStatus = 'ok' | 'too_few' | 'inconsistent' | 'implausible' | 'too_short';

export interface TapResult {
  status: TapStatus;
  rate: number | null;
  taps: number;
  /** median inter-tap interval in ms */
  medianIntervalMs: number | null;
  /** robust coefficient of variation (MAD-based) of intervals */
  cv: number | null;
  durationMs: number;
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function analyseTaps(tapsMs: number[], cfg: TapConfig): TapResult {
  const taps = tapsMs ?? [];
  const durationMs = taps.length > 1 ? taps[taps.length - 1] - taps[0] : 0;
  if (taps.length < cfg.minTaps) {
    return { status: 'too_few', rate: null, taps: taps.length, medianIntervalMs: null, cv: null, durationMs };
  }
  if (durationMs < cfg.minDurationSeconds * 1000) {
    return { status: 'too_short', rate: null, taps: taps.length, medianIntervalMs: null, cv: null, durationMs };
  }
  const intervals: number[] = [];
  for (let i = 1; i < taps.length; i++) {
    const dt = taps[i] - taps[i - 1];
    if (dt > 0) intervals.push(dt);
  }
  if (intervals.length < cfg.minTaps - 1) {
    return { status: 'too_few', rate: null, taps: taps.length, medianIntervalMs: null, cv: null, durationMs };
  }
  const med = median(intervals);
  const absDev = intervals.map((v) => Math.abs(v - med));
  const mad = median(absDev);
  const cv = med > 0 ? (1.4826 * mad) / med : 1;
  const rate = med > 0 ? 60000 / med : null;
  const medianIntervalMs = Math.round(med);

  // Keep the classic long-double-tap or hesitation out: reject if the taps are
  // irregular (robust CV above the threshold).
  if (cv > cfg.maxConsistencyCv) {
    return { status: 'inconsistent', rate: null, taps: taps.length, medianIntervalMs, cv: +cv.toFixed(3), durationMs };
  }
  if (rate === null || rate < cfg.minBpm || rate > cfg.maxBpm) {
    return {
      status: 'implausible',
      rate: rate !== null ? Math.round(rate) : null,
      taps: taps.length,
      medianIntervalMs,
      cv: +cv.toFixed(3),
      durationMs,
    };
  }
  return {
    status: 'ok',
    rate: Math.round(rate),
    taps: taps.length,
    medianIntervalMs,
    cv: +cv.toFixed(3),
    durationMs,
  };
}

/** Suggested minimum recording time: 8 taps at 15 bpm is 28 s. */
export function minTapSeconds(cfg: TapConfig): number {
  return Math.ceil(((cfg.minTaps - 1) * 60) / cfg.minBpm);
}
