import raw from '../../config/quality.json';

export interface QualityConfig {
  version: string;
  updated: string;
  capture: {
    fps: number;
    countSeconds: number;
    settleSeconds: number;
    frameWidth: number;
    frameHeight: number;
    gridCols: number;
    gridRows: number;
    requestedWidth: number;
    requestedHeight: number;
  };
  filter: {
    lowHz: number;
    highHz: number;
    order: number;
    detrendSeconds: number;
    padSeconds: number;
  };
  cells: { topFraction: number; concentrationHalfWidthHz: number };
  quality: {
    phoneMoved: { accelVarianceThreshold: number; windowSeconds: number; totalMovedSeconds: number };
    tooDark: { meanBrightnessMin: number };
    lowFrameRate?: { minFreshFps: number };
    babyMoved: { frameDiffThreshold: number; fractionMax: number; absMin?: number; floorFactor?: number; floorOffset?: number };
    noClearBreathing: {
    bandConcentrationMin: number;
    phaseCoherenceMin: number;
    splitHalfMin?: number;
  };
    methodsDisagree: { maxBpm: number };
    implausible: { minBpm: number; maxBpm: number };
  };
  tap: {
    minTaps: number;
    minDurationSeconds: number;
    maxConsistencyCv: number;
    minBpm: number;
    maxBpm: number;
  };
  escalation: { fastAckSeconds: number; productionAckSeconds: number; followUpDays: number };
  api: { maxWaveformPoints: number };
}

export const CONFIG = raw as unknown as QualityConfig;
export default CONFIG;
