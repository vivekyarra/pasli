import { describe, expect, it } from 'vitest';
import {
  DANGER_SIGNS,
  SECOND_COUNT_MIN_MS,
  evaluate,
  followUpDueDate,
  hasDangerSign,
  isFast,
  needsFollowUp,
  previousStillRelevant,
  type PreviousCount,
} from '../src/decision/rules';

const now = 1_800_000_000_000;

describe('WHO IMCI cut-offs', () => {
  it('uses 60 / 50 / 40 per minute for the three age bands', () => {
    expect(isFast('under2m', 59)).toBe(false);
    expect(isFast('under2m', 60)).toBe(true);
    expect(isFast('m2to11', 49)).toBe(false);
    expect(isFast('m2to11', 50)).toBe(true);
    expect(isFast('m12to59', 39)).toBe(false);
    expect(isFast('m12to59', 40)).toBe(true);
  });
});

describe('danger-sign override', () => {
  it('any danger sign is red regardless of a normal count', () => {
    for (const sign of DANGER_SIGNS) {
      const ev = evaluate({ ageBand: 'm2to11', rate: 28, dangerSigns: [sign], now });
      expect(ev.level).toBe('red');
      expect(ev.status).toBe('danger_sign');
      expect(ev.voice).toBe('red');
    }
    expect(hasDangerSign({ cannot_drink: false, chest_indrawing: true })).toBe(true);
    expect(hasDangerSign({ cannot_drink: false })).toBe(false);
  });
});

describe('two-count logic', () => {
  it('a single fast count is yellow and asks for a second count', () => {
    const ev = evaluate({ ageBand: 'm2to11', rate: 56, dangerSigns: [], now });
    expect(ev.level).toBe('yellow');
    expect(ev.status).toBe('fast_first');
    expect(ev.needsSecondCount).toBe(true);
    expect(ev.waitMs).toBe(SECOND_COUNT_MIN_MS);
  });

  it('two fast counts five minutes apart are red', () => {
    const prev: PreviousCount = { rate: 56, at: now - 6 * 60 * 1000, wasFast: true };
    const ev = evaluate({ ageBand: 'm2to11', rate: 54, dangerSigns: [], previous: prev, now });
    expect(ev.level).toBe('red');
    expect(ev.status).toBe('fast_confirmed');
    expect(ev.voice).toBe('red');
  });

  it('a fast second count too soon stays yellow and reports the wait', () => {
    const prev: PreviousCount = { rate: 56, at: now - 60 * 1000, wasFast: true };
    const ev = evaluate({ ageBand: 'm2to11', rate: 54, dangerSigns: [], previous: prev, now });
    expect(ev.level).toBe('yellow');
    expect(ev.status).toBe('fast_too_soon');
    expect(ev.needsSecondCount).toBe(true);
    expect(ev.waitMs).toBe(SECOND_COUNT_MIN_MS - 60 * 1000);
  });

  it('under 2 months uses the 60 cut-off and follows the same two-count rule', () => {
    const first = evaluate({ ageBand: 'under2m', rate: 62, dangerSigns: [], now });
    expect(first.level).toBe('yellow');
    const prev: PreviousCount = { rate: 62, at: now - 10 * 60 * 1000, wasFast: true };
    const second = evaluate({ ageBand: 'under2m', rate: 61, dangerSigns: [], previous: prev, now });
    expect(second.level).toBe('red');
  });

  it('a settled repeat after a first fast count is green', () => {
    const prev: PreviousCount = { rate: 56, at: now - 6 * 60 * 1000, wasFast: true };
    const ev = evaluate({ ageBand: 'm2to11', rate: 38, dangerSigns: [], previous: prev, now });
    expect(ev.level).toBe('green');
    expect(ev.status).toBe('normal');
  });

  it('within 5 below the cut-off is yellow (count again in 2 hours)', () => {
    const ev = evaluate({ ageBand: 'm12to59', rate: 37, dangerSigns: [], now });
    expect(ev.level).toBe('yellow');
    expect(ev.status).toBe('borderline');
    expect(ev.needsSecondCount).toBe(false);
  });

  it('below cut-off minus 5 is green', () => {
    const ev = evaluate({ ageBand: 'm12to59', rate: 34, dangerSigns: [], now });
    expect(ev.level).toBe('green');
    expect(ev.voice).toBe('green');
  });

  it('previous fast counts expire after 30 minutes', () => {
    expect(previousStillRelevant({ rate: 50, at: now - 60_000, wasFast: true }, now)).toBe(true);
    expect(previousStillRelevant({ rate: 50, at: now - 31 * 60_000, wasFast: true }, now)).toBe(false);
    expect(previousStillRelevant({ rate: 30, at: now - 60_000, wasFast: false }, now)).toBe(false);
  });
});

describe('follow-up helpers', () => {
  it('red and yellow need a day-3 follow-up, green does not', () => {
    expect(needsFollowUp('red')).toBe(true);
    expect(needsFollowUp('yellow')).toBe(true);
    expect(needsFollowUp('green')).toBe(false);
    expect(followUpDueDate(new Date(2026, 11, 19).getTime(), 3)).toBe('2026-12-22');
  });
});
