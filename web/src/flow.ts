import type { AnalysisResult } from './counter/dsp';
import { heatOverlayPng } from './components/HeatOverlay';
import type { AgeBand, DangerSign, Evaluation, Level } from './decision/rules';
import type { QualityInfo, ReadingPayload } from './api/types';

export type CountMethod = 'camera' | 'tap' | 'none';
export type ResultSource = 'camera' | 'video' | 'tap' | 'danger' | 'practice';

export interface ResultOutcome {
  id: string;
  createdAt: number;
  ageBand: AgeBand;
  method: CountMethod;
  /** null for danger-sign-only results (no count was taken) */
  rate: number | null;
  evaluation: Evaluation;
  dangerSigns: DangerSign[];
  analysis?: AnalysisResult;
  /** 320x240 JPEG data URL of the single still frame; stays on device */
  still?: string | null;
  practice: boolean;
  source: ResultSource;
  previousRate?: number | null;
  /** stored first-count reading when a red alert confirms a previous fast count */
  firstReading?: ReadingPayload | null;
}

export function qualityFromAnalysis(a: AnalysisResult): QualityInfo {
  return {
    bandConcentration: a.bandConcentration,
    phaseCoherence: a.phaseCoherence,
    methodDiff: a.methodDiff,
    confidence: a.confidence,
    freqRate: a.freqRate,
    timeRate: a.timeRate,
    meanBrightness: a.diagnostics.meanBrightness,
    movedFraction: a.diagnostics.movedFraction,
  };
}

/** Build the reading payload that is saved (numbers, checklist and waveform only). */
export function buildReadingPayload(outcome: ResultOutcome, familyId: string): ReadingPayload {
  const a = outcome.analysis;
  const payload: ReadingPayload = {
    id: outcome.id,
    familyId,
    ageBand: outcome.ageBand,
    createdAt: outcome.createdAt,
    method: outcome.method,
    rate: outcome.rate,
    level: outcome.evaluation.level,
    status: outcome.evaluation.status,
    cutoffBpm: outcome.evaluation.cutoffBpm,
    dangerSigns: outcome.dangerSigns,
    practice: outcome.practice,
  };
  if (a) {
    payload.quality = qualityFromAnalysis(a);
    payload.waveform = a.waveform;
    payload.waveformHz = a.waveformHz;
    payload.heatmap = a.heatmap;
    if (a.heatmap && a.heatmap.length) payload.overlayPng = heatOverlayPng(a.heatmap);
  }
  return payload;
}

export function levelColor(level: Level): string {
  if (level === 'red') return '#f87171';
  if (level === 'yellow') return '#fbbf24';
  return '#34d399';
}

export function qualityLabelKey(confidence: number | undefined): string {
  if (confidence === undefined) return 'result.quality.fair';
  if (confidence >= 0.72) return 'result.quality.good';
  if (confidence >= 0.45) return 'result.quality.fair';
  return 'result.quality.low';
}
