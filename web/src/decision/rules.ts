/**
 * Pasli decision rules (spec section 6).
 *
 * WHO IMCI fast-breathing cut-offs, danger-sign override, and the two-count
 * rule that reduces false alarms from crying, feeding or fever.
 */

export type AgeBand = 'under2m' | 'm2to11' | 'm12to59';
export type Level = 'green' | 'yellow' | 'red';

export const AGE_BANDS: { id: AgeBand; cutoffBpm: number; fastGapBpm: number }[] = [
  { id: 'under2m', cutoffBpm: 60, fastGapBpm: 5 },
  { id: 'm2to11', cutoffBpm: 50, fastGapBpm: 5 },
  { id: 'm12to59', cutoffBpm: 40, fastGapBpm: 5 },
];

export const DANGER_SIGNS = [
  'cannot_drink',
  'convulsion',
  'very_sleepy',
  'chest_indrawing',
  'grunting_blue',
] as const;
export type DangerSign = (typeof DANGER_SIGNS)[number];

export const CUTOFF: Record<AgeBand, number> = {
  under2m: 60,
  m2to11: 50,
  m12to59: 40,
};

/** Minimum spacing for the confirming second count (spec 6.3: at least 5 min). */
export const SECOND_COUNT_MIN_MS = 5 * 60 * 1000;
export const DANGER_OVERRIDE_REASON = 'danger_sign';

export interface PreviousCount {
  rate: number;
  at: number;
  wasFast: boolean;
}

export interface EvaluateInput {
  ageBand: AgeBand;
  rate: number;
  dangerSigns: DangerSign[];
  previous?: PreviousCount | null;
  now: number;
  /** 5 minutes in production; shortened only when running a labelled practice. */
  secondCountMinMs?: number;
}

export type ResultStatus =
  | 'danger_sign'
  | 'fast_first'
  | 'fast_confirmed'
  | 'fast_too_soon'
  | 'borderline'
  | 'normal';

export interface Evaluation {
  level: Level;
  status: ResultStatus;
  cutoffBpm: number;
  rate: number;
  fast: boolean;
  /** true when the parent should take a confirming count later */
  needsSecondCount: boolean;
  /** ms until the confirming count is allowed (0 when allowed now) */
  waitMs: number;
  /** voice clip to play: green / yellow / red */
  voice: 'green' | 'yellow' | 'red';
}

export function cutoffFor(ageBand: AgeBand): number {
  return CUTOFF[ageBand];
}

export function isFast(ageBand: AgeBand, rate: number): boolean {
  return rate >= CUTOFF[ageBand];
}

export function hasDangerSign(answers: Partial<Record<DangerSign, boolean>> | DangerSign[]): boolean {
  if (Array.isArray(answers)) return answers.length > 0;
  return DANGER_SIGNS.some((s) => answers[s] === true);
}

export function evaluate(input: EvaluateInput): Evaluation {
  const { ageBand, rate, dangerSigns, now } = input;
  const cutoff = CUTOFF[ageBand];
  const minGap = input.secondCountMinMs ?? SECOND_COUNT_MIN_MS;
  const fast = rate >= cutoff;

  // 1. Any danger sign is red, whatever the count says.
  if (dangerSigns.length > 0) {
    return {
      level: 'red',
      status: 'danger_sign',
      cutoffBpm: cutoff,
      rate,
      fast,
      needsSecondCount: false,
      waitMs: 0,
      voice: 'red',
    };
  }

  const prev = input.previous ?? null;

  if (prev && prev.wasFast) {
    const elapsed = now - prev.at;
    if (fast) {
      if (elapsed >= minGap) {
        // Fast on two counts at least 5 minutes apart -> red.
        return {
          level: 'red',
          status: 'fast_confirmed',
          cutoffBpm: cutoff,
          rate,
          fast,
          needsSecondCount: false,
          waitMs: 0,
          voice: 'red',
        };
      }
      // Second fast count came too early: still yellow, wait it out.
      return {
        level: 'yellow',
        status: 'fast_too_soon',
        cutoffBpm: cutoff,
        rate,
        fast,
        needsSecondCount: true,
        waitMs: Math.max(0, minGap - elapsed),
        voice: 'yellow',
      };
    }
    // The repeat settled: count again if anything changes (never "the child is fine").
    if (rate >= cutoff - 5) {
      return {
        level: 'yellow',
        status: 'borderline',
        cutoffBpm: cutoff,
        rate,
        fast,
        needsSecondCount: false,
        waitMs: 0,
        voice: 'yellow',
      };
    }
    return {
      level: 'green',
      status: 'normal',
      cutoffBpm: cutoff,
      rate,
      fast,
      needsSecondCount: false,
      waitMs: 0,
      voice: 'green',
    };
  }

  // First count.
  if (fast) {
    // Never red on a single fast count: crying, feeding and fever all raise the rate.
    return {
      level: 'yellow',
      status: 'fast_first',
      cutoffBpm: cutoff,
      rate,
      fast,
      waitMs: minGap,
      needsSecondCount: true,
      voice: 'yellow',
    };
  }
  if (rate >= cutoff - 5) {
    // Within 5 breaths below the cut-off -> yellow, count again in 2 hours.
    return {
      level: 'yellow',
      status: 'borderline',
      cutoffBpm: cutoff,
      rate,
      fast,
      needsSecondCount: false,
      waitMs: 0,
      voice: 'yellow',
    };
  }
  return {
    level: 'green',
    status: 'normal',
    cutoffBpm: cutoff,
    rate,
    fast,
    needsSecondCount: false,
    waitMs: 0,
    voice: 'green',
  };
}

/** Does this result create an ASHA follow-up (day-3 recheck)? */
export function needsFollowUp(level: Level): boolean {
  return level === 'red' || level === 'yellow';
}

/** Day-3 follow-up date as YYYY-MM-DD in local time. */
export function followUpDueDate(now: number, days = 3): string {
  const d = new Date(now + days * 24 * 60 * 60 * 1000);
  const y = d.getFullYear();
  const m = `${d.getMonth() + 1}`.padStart(2, '0');
  const day = `${d.getDate()}`.padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** A fast count from a previous session is only relevant for the next 30 minutes. */
export const PREVIOUS_COUNT_MAX_AGE_MS = 30 * 60 * 1000;

export function previousStillRelevant(prev: PreviousCount | null | undefined, now: number): boolean {
  return !!prev && prev.wasFast && now - prev.at <= PREVIOUS_COUNT_MAX_AGE_MS;
}
