/**
 * The last few counts, kept on this phone only, so a parent can see whether the
 * breathing is settling and show the numbers to a health worker or doctor.
 * No name, no photo, nothing uploaded from here.
 */
import type { AgeBand, Level } from './decision/rules';

export interface HistoryEntry {
  id: string;
  at: number;
  ageBand: AgeBand;
  /** null when a danger sign made the result red without a count */
  rate: number | null;
  level: Level;
  method: 'camera' | 'tap' | 'none';
  practice: boolean;
}

const KEY = 'pasli.history.v1';
const MAX = 20;
/** entries older than this are dropped: the list is about this illness, not a medical record */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export function loadHistory(now = Date.now()): HistoryEntry[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]') as HistoryEntry[];
    if (!Array.isArray(raw)) return [];
    return raw.filter((e) => e && typeof e.at === 'number' && now - e.at < MAX_AGE_MS).slice(0, MAX);
  } catch {
    return [];
  }
}

export function addHistory(entry: HistoryEntry): void {
  try {
    const next = [entry, ...loadHistory().filter((e) => e.id !== entry.id)].slice(0, MAX);
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* private mode or quota: history is optional */
  }
}

export function clearHistory(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

/** Plain-text summary for sharing. `t` is the i18n function. */
export function historyShareText(
  entries: HistoryEntry[],
  t: (key: string, vars?: Record<string, string | number>) => string,
  locale: string,
): string {
  const lines = entries
    .slice(0, 8)
    .reverse()
    .map((e) => {
      const when = new Date(e.at).toLocaleString(locale, {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      });
      const what = e.rate === null ? t('history.dangerSign') : t('history.perMin', { rate: e.rate });
      return `${when}: ${what} (${t(`history.level.${e.level}`)})${e.practice ? ` [${t('common.practice')}]` : ''}`;
    });
  const age = entries.length ? t(`age.${entries[0].ageBand}`) : '';
  return [t('history.shareTitle', { age }), ...lines, t('app.disclaimer')].join('\n');
}
