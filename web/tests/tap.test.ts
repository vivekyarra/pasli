import { describe, expect, it } from 'vitest';
import { analyseTaps } from '../src/counter/tap';
import { CONFIG } from '../src/config';

const cfg = CONFIG.tap;

function steadyTaps(rateBpm: number, count: number, jitterMs = 0, variant = 1): number[] {
  const out: number[] = [];
  let t = 1000;
  let s = variant;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296 - 0.5;
  };
  for (let i = 0; i < count; i++) {
    out.push(Math.round(t));
    t += 60000 / rateBpm + rnd() * 2 * jitterMs;
  }
  return out;
}

describe('tap-along fallback', () => {
  it('computes the median-interval rate from steady taps', () => {
    const r = analyseTaps(steadyTaps(30, 16), cfg);
    expect(r.status).toBe('ok');
    expect(r.rate).toBe(30);
  });

  it('rejects fewer than 8 taps', () => {
    expect(analyseTaps(steadyTaps(30, 7), cfg).status).toBe('too_few');
  });

  it('rejects inconsistent tapping', () => {
    const taps = [0, 500, 2400, 2800, 3200, 5000, 5300, 5600, 8000, 8300, 8600];
    expect(analyseTaps(taps, cfg).status).toBe('inconsistent');
    expect(analyseTaps(taps, cfg).rate).toBeNull();
  });

  it('accepts small human jitter', () => {
    const r = analyseTaps(steadyTaps(44, 20, 90, 5), cfg);
    expect(r.status).toBe('ok');
    expect(Math.abs((r.rate as number) - 44)).toBeLessThanOrEqual(1);
  });

  it('rejects an implausibly slow tap rate', () => {
    const slow = Array.from({ length: 9 }, (_, i) => i * 5000);
    expect(analyseTaps(slow, cfg).status).toBe('implausible');
  });
});
