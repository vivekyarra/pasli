/**
 * Local practice backend.
 *
 * Implements the same API contract as the AWS backend using localStorage, so
 * the full parent -> ASHA -> acknowledge -> outcome -> follow-up loop works
 * offline without an AWS account (and lets a judge open the ASHA dashboard in
 * a second tab on the same phone). Used only when VITE_API_URL is not set.
 */
import { followUpDueDate } from '../decision/rules';
import { fastAckWindowMs, normalizePhone } from './names';
import {
  ApiError,
  type AlertCreatePayload,
  type AlertRecord,
  type AlertStatus,
  type AlertStatusResponse,
  type AshaDashboard,
  type AshaProfile,
  type FollowUpRecord,
  type LinkInfo,
  type LoginResult,
  type Outcome,
  type PasliApi,
  type ReadingPayload,
  type ReadingRecord,
} from './types';

const DB_KEY = 'pasli.practice.db.v1';

interface StoredAsha extends AshaProfile {
  password: string;
}

interface StoredAlert extends AlertCreatePayload {
  ashaId: string;
  ackDeadline: number;
  anmDeadline: number;
  ackAt?: number | null;
  ackBy?: string | null;
  outcome?: Outcome | null;
  outcomeAt?: number | null;
}

interface StoredFollowup extends FollowUpRecord {
  ashaId: string;
}

interface PracticeDb {
  version: 1;
  ashas: StoredAsha[];
  links: { ashaId: string; familyId: string; linkedAt: number }[];
  readings: ReadingRecord[];
  alerts: StoredAlert[];
  followups: StoredFollowup[];
}

const FIRST_ASHA: StoredAsha = {
  id: 'asha_sunita',
  name: 'Sunita Devi',
  nameHi: 'सुनीता देवी',
  phone: '9876543210',
  password: 'pasli123',
  village: 'Rampur',
  villageHi: 'रामपुर',
  code: 'NURSE1',
  anmId: 'anm_meena',
  anmName: 'Meena Kumari',
  anmNameHi: 'मीना कुमारी',
  anmPhone: '9876500001',
  phcName: 'Rampur PHC',
  phcNameHi: 'रामपुर प्राथमिक स्वास्थ्य केंद्र',
  phcPhone: '108',
};

function initDb(): PracticeDb {
  return {
    version: 1,
    ashas: [{ ...FIRST_ASHA }],
    links: [],
    readings: [],
    alerts: [],
    followups: [],
  };
}

function readDb(): PracticeDb {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PracticeDb;
      if (parsed && parsed.version === 1 && Array.isArray(parsed.ashas) && parsed.ashas.length > 0) {
        parsed.links ??= [];
        parsed.readings ??= [];
        parsed.alerts ??= [];
        parsed.followups ??= [];
        return parsed;
      }
    }
  } catch {
    /* fall through to a fresh variant */
  }
  const fresh = initDb();
  writeDb(fresh);
  return fresh;
}

function writeDb(db: PracticeDb): void {
  // Keep the practice store bounded so localStorage never fills up.
  if (db.readings.length > 80) db.readings = db.readings.slice(-80);
  if (db.alerts.length > 40) db.alerts = db.alerts.slice(-40);
  if (db.followups.length > 80) db.followups = db.followups.slice(-80);
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
  } catch {
    // Quota: drop embedded images from the oldest readings, then retry once.
    db.readings = db.readings.slice(-30).map((r) => ({ ...r, overlayPng: undefined }));
    db.alerts = db.alerts.slice(-20).map((a) => ({
      ...a,
      readings: a.readings.map((r) => ({ ...r, overlayPng: undefined })),
    }));
    try {
      localStorage.setItem(DB_KEY, JSON.stringify(db));
    } catch {
      /* give up silently; practice data is best-effort */
    }
  }
}

function toProfile(a: StoredAsha): AshaProfile {
  const { password: _password, ...profile } = a;
  return profile;
}

function tokenFor(ashaId: string): string {
  return `practice.${ashaId}`;
}

function deriveStatus(a: StoredAlert, now: number): AlertStatus {
  if (a.ackAt) return 'acknowledged';
  if (now >= a.anmDeadline) return 'unanswered';
  if (now >= a.ackDeadline) return 'escalated_anm';
  return 'notified_asha';
}

function statusResponse(a: StoredAlert, asha: StoredAsha, now: number): AlertStatusResponse {
  const ackWindowSec = Math.round((a.ackDeadline - a.createdAt) / 1000);
  return {
    id: a.id,
    status: deriveStatus(a, now),
    familyId: a.familyId,
    ageBand: a.ageBand,
    dangerSigns: a.dangerSigns,
    readings: a.readings,
    parentPhone: a.parentPhone,
    ashaId: a.ashaId,
    ashaName: asha.name,
    ashaNameHi: asha.nameHi,
    anmName: asha.anmName,
    anmNameHi: asha.anmNameHi,
    anmPhone: asha.anmPhone,
    phcName: asha.phcName,
    phcNameHi: asha.phcNameHi,
    phcPhone: asha.phcPhone,
    createdAt: a.createdAt,
    ackDeadline: a.ackDeadline,
    anmDeadline: a.anmDeadline,
    ackAt: a.ackAt ?? null,
    ackBy: a.ackBy ?? null,
    outcome: a.outcome ?? null,
    outcomeAt: a.outcomeAt ?? null,
    escalationMode: 'fast',
    ackWindowSec,
  };
}

function addYellowFollowUp(db: PracticeDb, reading: ReadingPayload, link: { ashaId: string }): void {
  if (reading.level !== 'yellow') return;
  const id = `fu_${reading.id}`;
  if (db.followups.some((f) => f.id === id)) return;
  const dueAt = reading.createdAt + 3 * 24 * 60 * 60 * 1000;
  db.followups.push({
    id,
    alertId: null,
    readingId: reading.id,
    ashaId: link.ashaId,
    familyId: reading.familyId,
    ageBand: reading.ageBand,
    level: reading.level,
    dueDate: followUpDueDate(reading.createdAt, 3),
    dueAt,
    status: 'due',
    createdAt: reading.createdAt,
    outcome: null,
    outcomeAt: null,
  });
}

export class LocalApi implements PasliApi {
  mode = 'local' as const;

  private auth(token: string): { db: PracticeDb; asha: StoredAsha } {
    const db = readDb();
    if (!token || !token.startsWith('practice.')) throw new ApiError('unauthorized', 'Sign in required', 401);
    const ashaId = token.slice('practice.'.length);
    const asha = db.ashas.find((a) => a.id === ashaId);
    if (!asha) throw new ApiError('unauthorized', 'Unknown account', 401);
    return { db, asha };
  }

  async login(phone: string, password: string): Promise<LoginResult> {
    const db = readDb();
    const want = normalizePhone(phone);
    const asha = db.ashas.find((a) => normalizePhone(a.phone) === want && a.password === password);
    if (!asha) throw new ApiError('invalid_credentials', 'Wrong phone number or password', 401);
    return { token: tokenFor(asha.id), profile: toProfile(asha) };
  }

  async getMe(token: string): Promise<AshaProfile> {
    const { asha } = this.auth(token);
    return toProfile(asha);
  }

  async link(code: string, familyId: string, consent: boolean): Promise<LinkInfo> {
    if (!consent) throw new ApiError('consent_required', 'Consent is required to link', 400);
    if (!familyId) throw new ApiError('family_required', 'Missing family id', 400);
    const db = readDb();
    const wanted = (code || '').trim().toUpperCase();
    const asha = db.ashas.find((a) => a.code.toUpperCase() === wanted);
    if (!asha) throw new ApiError('code_not_found', 'Code not found', 404);
    const existing = db.links.find((l) => l.familyId === familyId);
    if (existing) {
      existing.ashaId = asha.id;
      existing.linkedAt = Date.now();
    } else {
      db.links.push({ ashaId: asha.id, familyId, linkedAt: Date.now() });
    }
    writeDb(db);
    return {
      ashaId: asha.id,
      ashaName: asha.name,
      ashaNameHi: asha.nameHi,
      village: asha.village,
      villageHi: asha.villageHi,
      code: asha.code,
    };
  }

  async saveReading(reading: ReadingPayload): Promise<{ id: string; s3Key?: string | null }> {
    if (!reading || !reading.id) throw new ApiError('invalid_reading', 'Missing reading id', 400);
    const db = readDb();
    const idx = db.readings.findIndex((r) => r.id === reading.id);
    const stored: ReadingRecord = { ...reading };
    if (idx >= 0) db.readings[idx] = stored;
    else db.readings.push(stored);
    const link = db.links.find((l) => l.familyId === reading.familyId);
    if (link) addYellowFollowUp(db, reading, link);
    writeDb(db);
    return { id: reading.id, s3Key: null };
  }

  async createAlert(payload: AlertCreatePayload): Promise<{ id: string; status: AlertStatus }> {
    if (payload.consent !== true) throw new ApiError('consent_required', 'Explicit consent is required', 400);
    if (!payload.id) throw new ApiError('invalid_alert', 'Missing alert id', 400);
    const db = readDb();
    const existing = db.alerts.find((a) => a.id === payload.id);
    if (existing) {
      return { id: existing.id, status: deriveStatus(existing, Date.now()) };
    }
    const link = db.links.find((l) => l.familyId === payload.familyId);
    if (!link) throw new ApiError('not_linked', 'No ASHA linked to this family', 409);
    const asha = db.ashas.find((a) => a.id === link.ashaId);
    if (!asha) throw new ApiError('not_linked', 'Linked ASHA not found', 409);
    const windowMs = fastAckWindowMs();
    const createdAt = payload.createdAt || Date.now();
    const alert: StoredAlert = {
      ...payload,
      createdAt,
      ashaId: asha.id,
      ackDeadline: createdAt + windowMs,
      anmDeadline: createdAt + 2 * windowMs,
      ackAt: null,
      ackBy: null,
      outcome: null,
      outcomeAt: null,
    };
    db.alerts.push(alert);
    // Also keep the readings in the readings table for ASHA history.
    for (const r of payload.readings) {
      if (!db.readings.some((x) => x.id === r.id)) db.readings.push({ ...r });
    }
    writeDb(db);
    return { id: alert.id, status: 'notified_asha' };
  }

  async getAlertStatus(id: string): Promise<AlertStatusResponse> {
    const db = readDb();
    const alert = db.alerts.find((a) => a.id === id);
    if (!alert) throw new ApiError('not_found', 'Alert not found', 404);
    const asha = db.ashas.find((a) => a.id === alert.ashaId);
    if (!asha) throw new ApiError('not_found', 'ASHA not found', 404);
    return statusResponse(alert, asha, Date.now());
  }

  async listAshaDashboard(token: string): Promise<AshaDashboard> {
    const { db, asha } = this.auth(token);
    const now = Date.now();
    const alerts: AlertRecord[] = db.alerts
      .filter((a) => a.ashaId === asha.id)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((a) => ({
        ...statusResponse(a, asha, now),
        level: a.level,
        practice: a.practice,
      }));
    const alertsById = new Map(alerts.map((a) => [a.id, a]));
    const followups: FollowUpRecord[] = db.followups
      .filter((f) => f.ashaId === asha.id)
      .sort((a, b) => a.dueAt - b.dueAt)
      .map((f) => {
        const { ashaId: _a, ...rest } = f;
        return { ...rest, alertStatus: f.alertId ? alertsById.get(f.alertId)?.status ?? null : null };
      });
    return { profile: toProfile(asha), alerts, followups, now };
  }

  async ackAlert(token: string, id: string): Promise<{ ok: true; status: AlertStatus; ackAt: number; ackBy: string }> {
    const { db, asha } = this.auth(token);
    const alert = db.alerts.find((a) => a.id === id);
    if (!alert) throw new ApiError('not_found', 'Alert not found', 404);
    if (alert.ashaId !== asha.id) throw new ApiError('forbidden', 'This alert belongs to another ASHA', 403);
    const now = Date.now();
    if (!alert.ackAt) {
      alert.ackAt = now;
      alert.ackBy = asha.name;
      // Follow-up is scheduled when the alert is acknowledged (state machine: ScheduleFollowUp).
      const fuId = `fu_${alert.id}`;
      if (!db.followups.some((f) => f.id === fuId)) {
        const dueAt = alert.createdAt + 3 * 24 * 60 * 60 * 1000;
        db.followups.push({
          id: fuId,
          alertId: alert.id,
          readingId: null,
          ashaId: asha.id,
          familyId: alert.familyId,
          ageBand: alert.ageBand,
          level: alert.level,
          dueDate: followUpDueDate(alert.createdAt, 3),
          dueAt,
          status: 'due',
          createdAt: now,
          outcome: null,
          outcomeAt: null,
        });
      }
      writeDb(db);
    }
    return { ok: true, status: 'acknowledged', ackAt: alert.ackAt, ackBy: alert.ackBy || asha.name };
  }

  async recordOutcome(token: string, id: string, outcome: Outcome): Promise<{ ok: true; outcome: Outcome; at: number }> {
    const { db, asha } = this.auth(token);
    const alert = db.alerts.find((a) => a.id === id);
    if (!alert) throw new ApiError('not_found', 'Alert not found', 404);
    if (alert.ashaId !== asha.id) throw new ApiError('forbidden', 'This alert belongs to another ASHA', 403);
    const now = Date.now();
    alert.outcome = outcome;
    alert.outcomeAt = now;
    const fu = db.followups.find((f) => f.alertId === alert.id);
    if (fu) {
      fu.outcome = outcome;
      fu.outcomeAt = now;
      fu.status = 'done';
    }
    writeDb(db);
    return { ok: true, outcome, at: now };
  }
}
