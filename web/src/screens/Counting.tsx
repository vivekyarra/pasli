import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { PracticeBadge, TopBar } from '../components/Chrome';
import { Icon } from '../components/Illustrations';
import { ProgressRing } from '../components/ProgressRing';
import { Waveform } from '../components/Waveform';
import { MotionRecorder, type CameraCapture } from '../counter/capture';
import { generateSignalCapture } from '../counter/signal';
import type { AnalysisResult } from '../counter/dsp';
import { CONFIG } from '../config';

export interface CountingOutput {
  analysis: AnalysisResult | null;
  still: string | null;
  practice: boolean;
}

type Phase = 'settle' | 'count' | 'processing';

export function CountingScreen({
  camera,
  practice,
  onComplete,
  onCancel,
}: {
  camera: CameraCapture | null;
  practice: null | 'normal' | 'fast';
  onComplete: (out: CountingOutput) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const [phase, setPhase] = useState<Phase>('settle');
  const [settleLeft, setSettleLeft] = useState(CONFIG.capture.settleSeconds);
  const [progress, setProgress] = useState(0);
  const [secLeft, setSecLeft] = useState(CONFIG.capture.countSeconds);
  const [wave, setWave] = useState<number[]>([]);
  const [moving, setMoving] = useState(false);
  const [babyMoving, setBabyMoving] = useState(false);
  const [speed, setSpeed] = useState<1 | 4>(4);
  const [fatal, setFatal] = useState<string | null>(null);

  const speedRef = useRef<1 | 4>(speed);
  speedRef.current = speed;
  const completeRef = useRef(onComplete);
  completeRef.current = onComplete;

  useEffect(() => {
    if (!practice && !camera) {
      setFatal('no_camera');
      return;
    }
    const worker = new Worker(new URL('../counter/worker.ts', import.meta.url), { type: 'module' });
    let disposed = false;
    let still: string | null = null;
    let finished = false;
    let stopLoop: (() => void) | null = null;
    let practiceTimer: number | null = null;
    let settleTimer: number | null = null;
    let motionTimer: number | null = null;
    const motion = new MotionRecorder();
    let recentDiffs: number[] = [];

    const finish = (samples: { t: number; mag: number }[]) => {
      if (finished) return;
      finished = true;
      if (practiceTimer) window.clearInterval(practiceTimer);
      stopLoop?.();
      setPhase('processing');
      worker.postMessage({ type: 'stop', motion: samples });
    };

    const finishCamera = () => {
      if (finished) return;
      const samples = motion.stop();
      finish(samples);
    };

    worker.onmessage = (ev: MessageEvent) => {
      if (disposed) return;
      const msg = ev.data as { type: 'live'; waveform: number[] } | { type: 'result'; result: AnalysisResult } | { type: 'error'; message: string };
      if (msg.type === 'live') {
        setWave(msg.waveform);
      } else if (msg.type === 'result') {
        completeRef.current({ analysis: msg.result, still, practice: !!practice });
      } else if (msg.type === 'error') {
        completeRef.current({ analysis: null, still, practice: !!practice });
      }
    };
    worker.onerror = () => {
      if (disposed) return;
      setFatal('worker');
      completeRef.current({ analysis: null, still, practice: !!practice });
    };

    // Camera or video path: let the motion tracker settle during the countdown.
    const fromFile = !practice && !!camera?.fileMode;
    const countSeconds = fromFile
      ? Math.min(CONFIG.capture.countSeconds, Math.floor(camera!.fileDuration - CONFIG.capture.settleSeconds - 0.5))
      : CONFIG.capture.countSeconds;
    if (fromFile) void camera!.playFile();
    if (!practice && camera) camera.startWarmup();

    const startCount = () => {
      if (disposed || finished) return;
      setPhase('count');
      setSettleLeft(0);
      worker.postMessage({ type: 'start', kind: practice ? 'intensity' : 'displacement' });

      if (practice) {
        const kind = practice;
        const cap = generateSignalCapture({
          rateBpm: kind === 'fast' ? 58 : 24,
          condition: 'bright',
          variant: kind === 'fast' ? 58 : 24,
          seconds: CONFIG.capture.countSeconds,
        });
        const total = cap.cells.length;
        let idx = 0;
        const pace = Math.max(4, Math.round(1000 / 15 / speedRef.current));
        practiceTimer = window.setInterval(() => {
          if (disposed || finished) return;
          if (idx >= total) {
            finish(cap.motion ?? []);
            return;
          }
          const ts = cap.timestamps[idx];
          const cells = cap.cells[idx];
          worker.postMessage(
            { type: 'frame', ts, cells, brightness: cap.brightness[idx], diff: cap.frameDiff[idx] },
            [cells.buffer],
          );
          idx++;
          setProgress(Math.min(1, ts / CONFIG.capture.countSeconds));
          setSecLeft(Math.max(0, Math.ceil(CONFIG.capture.countSeconds - ts)));
        }, pace);
        return;
      }

      // Camera path
      const cam = camera!;
      still = cam.grabStill();
      void cam.lockExposure(true);
      if (!fromFile) motion.start(); // a recorded file has no motion-sensor track
      recentDiffs = [];
      stopLoop = cam.startLoop({
        durationSec: countSeconds,
        keepWarm: true,
        onFrame: (f) => {
          worker.postMessage({ type: 'frame', ts: f.ts, cells: f.cells, brightness: f.brightness, diff: f.diff }, [
            f.cells.buffer,
          ]);
          recentDiffs.push(f.diff);
          if (recentDiffs.length > 24) recentDiffs.shift();
          const changed = recentDiffs.filter((d) => d > CONFIG.quality.babyMoved.frameDiffThreshold).length;
          setBabyMoving(changed >= 8);
        },
        onProgress: (_elapsed, frac) => {
          setProgress(frac);
          setSecLeft(Math.max(0, countSeconds - _elapsed));
        },
        onDone: () => finishCamera(),
      });
    };

    // 3-second settle before counting (shortened to ~1 s at 4x practice speed).
    const settleMs = (practice && speedRef.current === 4 ? 1 : CONFIG.capture.settleSeconds) * 1000;
    const settleEnd = Date.now() + settleMs;
    setSettleLeft(Math.ceil(settleMs / 1000));
    settleTimer = window.setInterval(() => {
      const left = settleEnd - Date.now();
      setSettleLeft(Math.max(0, Math.ceil(left / 1000)));
      if (left <= 0) {
        if (settleTimer) window.clearInterval(settleTimer);
        settleTimer = null;
        startCount();
      }
    }, 100);

    motionTimer = window.setInterval(() => {
      if (!practice && motion.sampleCount() > 0) setMoving(motion.isMoving(true));
    }, 250);

    return () => {
      disposed = true;
      if (settleTimer) window.clearInterval(settleTimer);
      if (practiceTimer) window.clearInterval(practiceTimer);
      if (motionTimer) window.clearInterval(motionTimer);
      stopLoop?.();
      camera?.stopLoop();
      void camera?.lockExposure(false);
      motion.stop();
      worker.terminate();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (fatal) {
    return (
      <div className="screen">
        <TopBar title={t('counting.title')} onBack={onCancel} />
        <div className="error-box">
          <Icon name="warning" size={20} />
          <span>{t('setup.cameraError')}</span>
        </div>
        <button type="button" className="btn btn-primary btn-lg" onClick={onCancel}>
          {t('common.back')}
        </button>
      </div>
    );
  }

  const ringColor = phase === 'settle' ? '#94a3b8' : '#9bdcff';

  return (
    <div className="screen counting-screen">
      <div className="counting-top">
        <button type="button" className="icon-btn" onClick={onCancel} aria-label={t('counting.cancel')} disabled={phase === 'processing'}>
          <Icon name="arrowLeft" size={26} />
        </button>
        <div className="counting-status">
          {phase === 'settle' && <strong>{t('counting.settle')}</strong>}
          {phase === 'count' && <strong>{t('counting.title')}</strong>}
        </div>
        <span className="icon-btn ghost" />
      </div>

      {practice && <PracticeBadge label={t('counting.practiceBadge')} />}

      {practice && phase === 'settle' && (
        <div className="speed-toggle" role="group" aria-label={t('counting.practiceSpeed')}>
          <span>{t('counting.practiceSpeed')}</span>
          <div>
            <button type="button" className={speed === 1 ? 'on' : ''} onClick={() => setSpeed(1)}>
              1×
            </button>
            <button type="button" className={speed === 4 ? 'on' : ''} onClick={() => setSpeed(4)}>
              4×
            </button>
          </div>
        </div>
      )}

      <div className="count-stage">
        {phase === 'settle' ? (
          <ProgressRing progress={1} size={244} stroke={10} color="rgba(148,163,184,.25)" track="rgba(148,163,184,.12)">
            <div className="settle-num">{settleLeft}</div>
            <div className="settle-sub">{t('counting.settleSub', { n: settleLeft })}</div>
          </ProgressRing>
        ) : (
          <ProgressRing progress={progress} size={244} stroke={12} color={ringColor}>
            <div className="count-num">{phase === 'processing' ? '…' : Math.ceil(secLeft)}</div>
            <div className="count-sub">{phase === 'processing' ? t('common.loading') : t('counting.leftShort')}</div>
          </ProgressRing>
        )}
      </div>

      <div className="count-live">
        <div className="count-live-label">
          <Icon name="wave" size={16} />
          <span>{t('counting.signal')}</span>
          {phase !== 'settle' && <span className="count-live-now">{Math.max(0, Math.ceil(secLeft))}s</span>}
        </div>
        <Waveform data={wave} live height={92} color="#9bdcff" />
      </div>

      <div className="count-hints">
        <span className={`chip ${moving ? 'chip--red' : 'chip--teal'}`}>
          <Icon name="shake" size={14} />
          {moving ? t('counting.moving') : t('counting.keepStill')}
        </span>
        {babyMoving && (
          <span className="chip chip--amber">
            <Icon name="baby" size={14} />
            {t('counting.babyMoving')}
          </span>
        )}
      </div>

      <div className="count-footer">
        <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={phase === 'processing'}>
          {t('counting.cancel')}
        </button>
        {phase !== 'settle' && (
          <span className="count-remaining">{t('counting.secLeft', { s: Math.max(0, Math.ceil(secLeft)) })}</span>
        )}
      </div>
    </div>
  );
}
