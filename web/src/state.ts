import type { LinkInfo, ReadingPayload } from './api/types';
import type { AgeBand, DangerSign, PreviousCount } from './decision/rules';

export interface StoredPrevious extends PreviousCount {
  reading?: ReadingPayload;
}

export interface Session {
  familyId: string;
  ageBand: AgeBand | null;
  dangerSigns: DangerSign[];
  link: LinkInfo | null;
  previous: StoredPrevious | null;
  lastAlert: { id: string; createdAt: number } | null;
  /** phone numbers the parent saved for a one-tap message or call; kept on this phone only */
  contacts: Contacts;
}

export interface Contacts {
  asha: string;
  anm: string;
  /** the parent's own number, shared with the nurse only when an alert is sent */
  self?: string;
}

/** Keep the last ten digits of whatever was typed. */
export function cleanPhone(raw: string): string {
  return (raw || '').replace(/\D/g, '').slice(-10);
}

const KEY = 'pasli.session.v1';

export function randomHex(bytes = 16): string {
  const arr = new Uint8Array(bytes);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < bytes; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function uuid(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch {
    /* fall through */
  }
  const h = randomHex(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

function freshSession(): Session {
  return {
    familyId: randomHex(16),
    ageBand: null,
    dangerSigns: [],
    link: null,
    previous: null,
    lastAlert: null,
    contacts: { asha: '', anm: '' },
  };
}

export function loadSession(): Session {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Session>;
      const base = freshSession();
      return {
        ...base,
        ...parsed,
        familyId: parsed.familyId || base.familyId,
        dangerSigns: Array.isArray(parsed.dangerSigns) ? parsed.dangerSigns : [],
        link: parsed.link ?? null,
        previous: parsed.previous ?? null,
        lastAlert: parsed.lastAlert ?? null,
        contacts: {
          asha: cleanPhone(parsed.contacts?.asha ?? ''),
          anm: cleanPhone(parsed.contacts?.anm ?? ''),
          self: cleanPhone(parsed.contacts?.self ?? ''),
        },
      };
    }
  } catch {
    /* ignore */
  }
  const s = freshSession();
  saveSession(s);
  return s;
}

export function saveSession(s: Session): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore (private mode / quota) */
  }
}

// ASHA auth (token + cached profile) persists separately.
const ASHA_KEY = 'pasli.asha.auth.v1';

export interface AshaAuth {
  token: string;
  profileJson: string;
}

export function loadAshaAuth(): AshaAuth | null {
  try {
    const raw = localStorage.getItem(ASHA_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AshaAuth;
    if (parsed && parsed.token) return parsed;
  } catch {
    /* ignore */
  }
  return null;
}

export function saveAshaAuth(auth: AshaAuth | null): void {
  try {
    if (auth) localStorage.setItem(ASHA_KEY, JSON.stringify(auth));
    else localStorage.removeItem(ASHA_KEY);
  } catch {
    /* ignore */
  }
}

/** Days overdue relative to local midnight today: positive = late, 0 = today, negative = upcoming. */
export function dueDayDelta(dueAt: number, now = Date.now()): number {
  const d1 = new Date(dueAt);
  d1.setHours(0, 0, 0, 0);
  const d2 = new Date(now);
  d2.setHours(0, 0, 0, 0);
  return Math.round((d2.getTime() - d1.getTime()) / (24 * 60 * 60 * 1000));
}
