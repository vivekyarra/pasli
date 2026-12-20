import type { AgeBand, DangerSign, Level, ResultStatus } from '../decision/rules';

export type AlertStatus = 'notified_asha' | 'acknowledged' | 'escalated_anm' | 'unanswered';
export type Outcome = 'visited' | 'referred_phc' | 'at_hospital' | 'false_alarm';
export const OUTCOMES: Outcome[] = ['visited', 'referred_phc', 'at_hospital', 'false_alarm'];

export interface AshaProfile {
  id: string;
  name: string;
  nameHi?: string;
  phone: string;
  village: string;
  villageHi?: string;
  code: string;
  anmId: string;
  anmName: string;
  anmNameHi?: string;
  anmPhone: string;
  phcName: string;
  phcNameHi?: string;
  phcPhone: string;
}

export interface LinkInfo {
  ashaId: string;
  ashaName: string;
  ashaNameHi?: string;
  village: string;
  villageHi?: string;
  code: string;
}

export interface QualityInfo {
  bandConcentration?: number;
  phaseCoherence?: number;
  methodDiff?: number | null;
  confidence?: number;
  freqRate?: number | null;
  timeRate?: number | null;
  meanBrightness?: number;
  movedFraction?: number;
  [k: string]: unknown;
}

export interface ReadingPayload {
  id: string;
  familyId: string;
  ageBand: AgeBand;
  createdAt: number;
  method: 'camera' | 'tap' | 'none';
  rate: number | null;
  level: Level;
  status: ResultStatus | 'practice';
  cutoffBpm: number;
  dangerSigns: DangerSign[];
  quality?: QualityInfo;
  waveform?: number[];
  waveformHz?: number;
  heatmap?: number[];
  /** transparent heat-overlay PNG as a data URL; stored as overlay.png in S3 */
  overlayPng?: string;
  practice?: boolean;
}

export interface ReadingRecord extends ReadingPayload {
  s3Key?: string | null;
}

export interface AlertCreatePayload {
  id: string;
  familyId: string;
  ageBand: AgeBand;
  level: 'red';
  dangerSigns: DangerSign[];
  readings: ReadingPayload[];
  consent: true;
  createdAt: number;
  practice?: boolean;
  /** shared by the parent so the nurse can call back; optional */
  parentPhone?: string;
}

export interface AlertStatusResponse {
  id: string;
  /** shared by the parent so the nurse can call back */
  parentPhone?: string;
  status: AlertStatus;
  familyId: string;
  ageBand: AgeBand;
  dangerSigns: DangerSign[];
  readings: ReadingPayload[];
  ashaId: string;
  ashaName: string;
  ashaNameHi?: string;
  anmName: string;
  anmNameHi?: string;
  anmPhone: string;
  phcName: string;
  phcNameHi?: string;
  phcPhone: string;
  createdAt: number;
  ackDeadline: number;
  anmDeadline: number;
  ackAt?: number | null;
  ackBy?: string | null;
  outcome?: Outcome | null;
  outcomeAt?: number | null;
  escalationMode: 'fast' | 'production';
  /** ack window length in seconds (for the UI note) */
  ackWindowSec: number;
}

export interface AlertRecord extends AlertStatusResponse {
  level: Level;
  practice?: boolean;
  parentPhone?: string;
}

export interface FollowUpRecord {
  id: string;
  alertId: string | null;
  readingId: string | null;
  familyId: string;
  ageBand: AgeBand;
  level: Level;
  dueDate: string;
  dueAt: number;
  status: 'due' | 'done';
  createdAt: number;
  outcome?: Outcome | null;
  outcomeAt?: number | null;
  /** current derived status of the related alert, if any */
  alertStatus?: AlertStatus | null;
}

export interface AshaDashboard {
  profile: AshaProfile;
  alerts: AlertRecord[];
  followups: FollowUpRecord[];
  now: number;
}

export interface LoginResult {
  token: string;
  profile: AshaProfile;
}

export interface PasliApi {
  mode: 'local' | 'live';
  login(phone: string, password: string): Promise<LoginResult>;
  getMe(token: string): Promise<AshaProfile>;
  link(code: string, familyId: string, consent: boolean): Promise<LinkInfo>;
  saveReading(reading: ReadingPayload): Promise<{ id: string; s3Key?: string | null }>;
  createAlert(payload: AlertCreatePayload): Promise<{ id: string; status: AlertStatus }>;
  getAlertStatus(id: string): Promise<AlertStatusResponse>;
  listAshaDashboard(token: string): Promise<AshaDashboard>;
  ackAlert(token: string, id: string): Promise<{ ok: true; status: AlertStatus; ackAt: number; ackBy: string }>;
  recordOutcome(token: string, id: string, outcome: Outcome): Promise<{ ok: true; outcome: Outcome; at: number }>;
}

export class ApiError extends Error {
  code: string;
  status: number;
  constructor(code: string, message?: string, status = 400) {
    super(message ?? code);
    this.code = code;
    this.status = status;
  }
}
