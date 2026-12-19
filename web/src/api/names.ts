import { CONFIG } from '../config';

/** Normalise an Indian mobile number to 10 digits (strips +91, spaces, dashes). */
export function normalizePhone(raw: string): string {
  const digits = (raw || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

/** E.164 format used by Cognito phone_number usernames. */
export function toE164(raw: string): string {
  const d = normalizePhone(raw);
  if (/^[6-9]\d{9}$/.test(d)) return `+91${d}`;
  if ((raw || '').trim().startsWith('+')) return (raw || '').trim().replace(/[\s-]/g, '');
  return d;
}

export function pickName(p: { name: string; nameHi?: string }, lang: 'hi' | 'en'): string {
  return lang === 'hi' && p.nameHi ? p.nameHi : p.name;
}

export function pickVillage(p: { village: string; villageHi?: string }, lang: 'hi' | 'en'): string {
  return lang === 'hi' && p.villageHi ? p.villageHi : p.village;
}

export function pickAnmName(p: { anmName: string; anmNameHi?: string }, lang: 'hi' | 'en'): string {
  return lang === 'hi' && p.anmNameHi ? p.anmNameHi : p.anmName;
}

export function pickPhcName(p: { phcName: string; phcNameHi?: string }, lang: 'hi' | 'en'): string {
  return lang === 'hi' && p.phcNameHi ? p.phcNameHi : p.phcName;
}

/** Practice ack window in ms: ?ackSec=… (3–600) > VITE_FAST_ACK_SECONDS > config (30 s). */
export function fastAckWindowMs(): number {
  try {
    if (typeof window !== 'undefined') {
      const q = new URLSearchParams(window.location.search).get('ackSec');
      if (q) {
        const n = Number(q);
        if (Number.isFinite(n) && n >= 3 && n <= 600) return n * 1000;
      }
    }
  } catch {
    /* ignore */
  }
  const env = Number((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_FAST_ACK_SECONDS);
  if (Number.isFinite(env) && env >= 3 && env <= 600) return env * 1000;
  return CONFIG.escalation.fastAckSeconds * 1000;
}
