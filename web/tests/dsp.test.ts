import { describe, expect, it } from 'vitest';
import { analyzeCapture, bandConcentration, fft, powerSpectrum, thresholdsFromConfig, type AnalysisResult } from '../src/counter/dsp';
import { generateSyntheticCapture, type Condition } from '../src/counter/synthetic';
import { CONFIG } from '../src/config';

const TH = thresholdsFromConfig(CONFIG);

function run(rateBpm: number, condition: Condition, seed = 1, seconds = 30): AnalysisResult {
  const cap = generateSyntheticCapture({ rateBpm, condition, seed, seconds });
  return analyzeCapture(cap, TH);
}

describe('FFT and spectral helpers', () => {
  it('finds the frequency of a pure tone', () => {
    const fs = 15;
    const n = 512;
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    for (let i = 0; i < n; i++) re[i] = Math.sin((2 * Math.PI * 1.0 * i) / fs);
    fft(re, im);
    let best = 0;
    let bestBin = 0;
    for (let k = 1; k < n / 2; k++) {
      const p = re[k] * re[k] + im[k] * im[k];
      if (p > best) {
        best = p;
        bestBin = k;
      }
    }
    expect((bestBin * fs) / n).toBeCloseTo(1.0, 1);
  });

  it('reports high band concentration for a clean in-band tone and low for white noise', () => {
    const fs = 15;
    const n = 450;
    const tone = new Float64Array(n);
    for (let i = 0; i < n; i++) tone[i] = Math.sin((2 * Math.PI * 0.5 * i) / fs);
    const toneBand = bandConcentration(powerSpectrum(tone), fs, 0.25, 1.6, 0.1);
    expect(toneBand.concentration).toBeGreaterThan(0.9);
    expect(toneBand.peakHz).toBeCloseTo(0.5, 1);

    let s = 12345;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296 - 0.5;
    };
    const noise = new Float64Array(n);
    for (let i = 0; i < n; i++) noise[i] = rnd() * 10;
    const noiseBand = bandConcentration(powerSpectrum(noise), fs, 0.25, 1.6, 0.1);
    expect(noiseBand.concentration).toBeLessThan(0.5);
  });
});

describe('breath counter — synthetic paced breathing (adult-proxy signal)', () => {
  const rates = [20, 30, 40, 50, 60];
  for (const rate of rates) {
    it(`measures ${rate} bpm in bright conditions within 1 bpm`, () => {
      const res = run(rate, 'bright', rate * 7 + 3);
      expect(res.status, JSON.stringify(res.checks)).toBe('ok');
      expect(res.rate).not.toBeNull();
      expect(Math.abs((res.rate as number) - rate)).toBeLessThanOrEqual(1);
      expect(res.methodDiff).not.toBeNull();
      expect(res.methodDiff as number).toBeLessThan(4);
    });
  }

  it('accepts dim-room and thick-razai signals at 30 bpm for most seeds', () => {
    for (const condition of ['dim', 'razai'] as Condition[]) {
      let accepted = 0;
      let totalError = 0;
      const N = 8;
      for (let s = 1; s <= N; s++) {
        const res = run(30, condition, 100 + s);
        if (res.status === 'ok' && res.rate !== null) {
          accepted++;
          totalError += Math.abs(res.rate - 30);
        }
      }
      expect(accepted / N, `${condition} refusal rate too high`).toBeGreaterThanOrEqual(0.75);
      expect(totalError / Math.max(1, accepted)).toBeLessThanOrEqual(2);
    }
  });
});

describe('quality gate refuses rather than guesses', () => {
  it('refuses a shaken phone', () => {
    const res = run(30, 'shake', 9);
    expect(res.status).toBe('refused');
    expect(res.reason).toBe('phone_moved');
    expect(res.rate).toBeNull();
  });

  it('refuses when the lens is covered / too dark', () => {
    const res = run(30, 'cover', 9);
    expect(res.status).toBe('refused');
    expect(res.reason).toBe('too_dark');
    expect(res.rate).toBeNull();
  });

  it('refuses when the baby rolls over', () => {
    const res = run(30, 'rollover', 9);
    expect(res.status).toBe('refused');
    expect(res.reason).toBe('baby_moved');
    expect(res.rate).toBeNull();
  });

  it('refuses when there is no breathing motion', () => {
    const res = run(30, 'apnea', 9);
    expect(res.status).toBe('refused');
    expect(res.reason).toBe('no_clear_breathing');
    expect(res.rate).toBeNull();
  });

  it('refuses a recording that is too short', () => {
    const res = run(30, 'bright', 3, 2);
    expect(res.status).toBe('refused');
    expect(res.reason).toBe('not_enough_data');
  });
});
