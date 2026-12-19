import { describe, expect, it } from 'vitest';
import { resultShareText } from '../src/share';
import type { ResultOutcome } from '../src/flow';

const t = (key: string, vars?: Record<string, string | number>) =>
  key + (vars ? `(${Object.values(vars).join(',')})` : '');

function outcome(partial: Partial<ResultOutcome>): ResultOutcome {
  return {
    id: 'r1',
    createdAt: Date.UTC(2026, 11, 19, 21, 30),
    ageBand: 'm2to11',
    method: 'camera',
    rate: 29,
    evaluation: {
      level: 'green',
      status: 'normal',
      cutoffBpm: 50,
      rate: 29,
      fast: false,
      needsSecondCount: false,
      waitMs: 0,
      voice: 'green',
    },
    dangerSigns: [],
    practice: false,
    source: 'video',
    ...partial,
  };
}

describe('result share text', () => {
  it('carries the title, the count, the age band, the cut-off and the disclaimer', () => {
    const lines = resultShareText(outcome({}), t, 'en-IN').split('\n');
    expect(lines[0]).toBe('app.name: result.title.green');
    expect(lines[1]).toContain('history.perMin(29)');
    expect(lines[1]).toContain('age.m2to11');
    expect(lines[2]).toBe('result.cutoff(50)');
    expect(lines[3]).toBe('app.disclaimer');
  });

  it('names a danger sign instead of a count when no count was taken', () => {
    const text = resultShareText(outcome({ rate: null, source: 'danger' }), t, 'en-IN');
    expect(text).toContain('result.title.danger');
    expect(text).toContain('history.dangerSign');
  });
});
