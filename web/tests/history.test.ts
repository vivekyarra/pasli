import { describe, expect, it } from 'vitest';
import { historyShareText, type HistoryEntry } from '../src/history';

const t = (key: string, vars?: Record<string, string | number>) =>
  key + (vars ? `(${Object.values(vars).join(',')})` : '');

describe('recent counts share text', () => {
  const at = Date.UTC(2026, 11, 19, 21, 30);
  const entries: HistoryEntry[] = [
    { id: 'b', at: at + 6 * 60000, ageBand: 'm2to11', rate: 58, level: 'red', method: 'camera', practice: false },
    { id: 'a', at, ageBand: 'm2to11', rate: 57, level: 'yellow', method: 'camera', practice: false },
    { id: 'c', at: at - 3600000, ageBand: 'm2to11', rate: null, level: 'red', method: 'none', practice: true },
  ];

  it('lists counts oldest first, names the age band, and ends with the disclaimer', () => {
    const text = historyShareText(entries, t, 'en-IN').split('\n');
    expect(text[0]).toBe('history.shareTitle(age.m2to11)');
    expect(text[1]).toContain('history.dangerSign');
    expect(text[1]).toContain('[common.practice]');
    expect(text[2]).toContain('history.perMin(57)');
    expect(text[3]).toContain('history.perMin(58)');
    expect(text[3]).toContain('history.level.red');
    expect(text[text.length - 1]).toBe('app.disclaimer');
  });

  it('contains no name, phone number or identifier', () => {
    const text = historyShareText(entries, t, 'en-IN');
    for (const e of entries) expect(text).not.toContain(e.id + ' ');
    expect(text).not.toMatch(/\d{10}/);
  });
});
