import { describe, expect, it } from 'vitest';
import { analyzeCapture, adaptiveDiffThreshold, thresholdsFromConfig } from '../src/counter/dsp';
import { generateSceneCapture, type SceneOptions } from '../src/counter/scene';
import { CONFIG } from '../src/config';

const TH = thresholdsFromConfig(CONFIG);
const BRIGHT = { ampPx: 0.5, noise: 3, contrast: 14, mean: 120 };

function run(o: Partial<SceneOptions> & { rateBpm: number; variant: number }) {
  return analyzeCapture(generateSceneCapture({ ...BRIGHT, ...o }), TH);
}

describe('optical scene model — textured blanket, sub-pixel motion, sensor noise', () => {
  it('counts a half-pixel chest movement at 24, 42 and 58 bpm', () => {
    for (const bpm of [24, 42, 58]) {
      const res = run({ rateBpm: bpm, variant: bpm });
      expect(res.status, JSON.stringify(res.checks)).toBe('ok');
      expect(Math.abs((res.rate as number) - bpm)).toBeLessThanOrEqual(1);
    }
  }, 60000);

  it('is not fooled by whole-frame light flicker when the baby is breathing', () => {
    // 2% brightness oscillation at 0.4 Hz would read as 24/min if it were counted.
    const res = run({ rateBpm: 52, variant: 7, flickerAmp: 0.02, flickerHz: 0.4 });
    expect(res.status, JSON.stringify(res.checks)).toBe('ok');
    expect(Math.abs((res.rate as number) - 52)).toBeLessThanOrEqual(1);
  }, 60000);

  it('refuses light flicker with no breathing instead of reporting the flicker rate', () => {
    for (const [amp, hz] of [
      [0.02, 0.4],
      [0.05, 0.7],
    ]) {
      for (const variant of [1, 2, 3]) {
        const res = run({ rateBpm: 0, ampPx: 0, variant, flickerAmp: amp, flickerHz: hz });
        expect(res.status, `flicker ${amp}@${hz} variant ${variant}`).toBe('refused');
        expect(res.rate).toBeNull();
      }
    }
  }, 60000);

  it('does not mistake dark-room sensor noise for the baby moving', () => {
    const cap = generateSceneCapture({ rateBpm: 30, ampPx: 0.5, noise: 8, contrast: 5, mean: 40, variant: 4 });
    const res = analyzeCapture(cap, TH);
    expect(res.reason).not.toBe('baby_moved');
    // the adaptive threshold sits above the steady noise floor
    const floor = [...cap.frameDiff].slice(1).sort((a, b) => a - b)[Math.floor(cap.frameDiff.length * 0.2)];
    expect(adaptiveDiffThreshold(cap.frameDiff, TH.babyMoved)).toBeGreaterThan(floor * 2);
  }, 60000);
});

describe('stale frames — a camera or stream that repeats the picture', () => {
  it('refuses a recording that only refreshes about twice a second, instead of reading the gaps', async () => {
    const { staleFrames } = await import('../src/counter/dsp');
    const cap = generateSceneCapture({ ...BRIGHT, rateBpm: 44, variant: 11 });
    // Hold each picture for 8 frames: 15 fps delivered, under 2 fps of real picture.
    for (let f = 0; f < cap.cells.length; f++) {
      if (f % 8 !== 0) {
        cap.cells[f] = cap.cells[f - (f % 8)];
        cap.frameDiff[f] = 0.001;
      }
    }
    expect(staleFrames(cap.frameDiff).fraction).toBeGreaterThan(0.8);
    const res = analyzeCapture(cap, TH);
    expect(res.status).toBe('refused');
    expect(res.reason).toBe('low_frame_rate');
    expect(res.rate).toBeNull();
  }, 60000);

  it('leaves an ordinary recording alone', async () => {
    const { staleFrames } = await import('../src/counter/dsp');
    const cap = generateSceneCapture({ ...BRIGHT, rateBpm: 30, variant: 12 });
    expect(staleFrames(cap.frameDiff).fraction).toBeLessThan(0.05);
  }, 60000);
});
