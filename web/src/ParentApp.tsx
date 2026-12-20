import { addHistory } from './history';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from './i18n';
import { flushOutbox, submitAlert, submitReading } from './api/client';
import { countOutbox } from './api/queue';
import type { AlertCreatePayload, ReadingPayload } from './api/types';
import { CameraCapture } from './counter/capture';
import type { AnalysisResult } from './counter/dsp';
import {
  DANGER_SIGNS,
  SECOND_COUNT_MIN_MS,
  evaluate,
  previousStillRelevant,
  type DangerSign,
} from './decision/rules';
import { buildReadingPayload, type CountMethod, type ResultOutcome, type ResultSource } from './flow';
import { loadSession, saveSession, uuid, type Session, type StoredPrevious } from './state';
import { HomeScreen } from './screens/Home';
import { AgeScreen } from './screens/Age';
import { DangerScreen } from './screens/Danger';
import { SetupScreen } from './screens/Setup';
import { CountingScreen, type CountingOutput } from './screens/Counting';
import { ResultScreen } from './screens/Result';
import { RefusedScreen } from './screens/Refused';
import { TapScreen } from './screens/Tap';
import { LinkScreen } from './screens/Link';
import { AlertStatusScreen } from './screens/AlertStatus';
import { AboutScreen } from './screens/About';

type Screen =
  | 'home'
  | 'age'
  | 'danger'
  | 'setup'
  | 'counting'
  | 'result'
  | 'refused'
  | 'tap'
  | 'link'
  | 'alertStatus'
  | 'about';

type TapOrigin = 'refused' | 'setup';

/** Practice-only shortened second-count wait (labelled; production is 5 minutes). */
const PRACTICE_SECOND_COUNT_MS = 20_000;

const FALLBACK_REFUSAL: AnalysisResult = {
  status: 'refused',
  rate: null,
  freqRate: null,
  timeRate: null,
  bandConcentration: 0,
  peakAgreement: 0,
  phaseCoherence: 0,
  splitHalf: 0,
  methodDiff: null,
  peakCount: 0,
  reason: 'not_enough_data',
  diagnostics: {
    frames: 0,
    elapsedSec: 0,
    meanBrightness: 0,
    movedSeconds: 0,
    motionAvailable: false,
    movedFraction: 0,
    peakAgreement: 0,
    phaseCoherence: 0,
    topCellConcentration: 0,
  },
  waveform: [],
  waveformHz: 15,
  heatmap: [],
  cellsUsed: [],
  confidence: 0,
  checks: [{ name: 'data', passed: false, detail: 'recording failed' }],
};

export function ParentApp({
  initialScreen = 'home',
  initialCode = '',
  onExitToHome,
}: {
  initialScreen?: 'home' | 'link';
  initialCode?: string;
  onExitToHome?: () => void;
}) {
  const { t } = useI18n();

  const [session, setSession] = useState<Session>(() => loadSession());
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const setSess = useCallback((updater: (s: Session) => Session) => {
    setSession((prev) => {
      const next = updater(prev);
      saveSession(next);
      return next;
    });
  }, []);

  const [screen, setScreen] = useState<Screen>(initialScreen);
  const [initialRoute] = useState<Screen>(initialScreen);

  // Count flow state
  const [dangerIndex, setDangerIndex] = useState(0);
  const [practiceKind, setPracticeKind] = useState<'normal' | 'fast' | null>(null);
  const [runId, setRunId] = useState(0);
  const [fromFile, setFromFile] = useState(false);
  /** the chosen clip, kept in memory only so the parent can attach it when sharing */
  const videoFileRef = useRef<File | null>(null);
  const [videoError, setVideoError] = useState<'short' | 'unreadable' | null>(null);
  const [camera, setCamera] = useState<CameraCapture | null>(null);
  const cameraRef = useRef<CameraCapture | null>(null);
  const [outcome, setOutcome] = useState<ResultOutcome | null>(null);
  const [refused, setRefused] = useState<{ analysis: AnalysisResult; practice: boolean } | null>(null);
  const [tapOrigin, setTapOrigin] = useState<TapOrigin>('refused');

  // Alert state
  const [alertView, setAlertView] = useState<{ id: string; queued: boolean } | null>(null);
  const [resultAlertId, setResultAlertId] = useState<string | null>(null);
  const [resultAlertQueued, setResultAlertQueued] = useState(false);
  const [alertBusy, setAlertBusy] = useState(false);
  const [alertError, setAlertError] = useState<string | null>(null);

  // Link state
  const [linkOrigin, setLinkOrigin] = useState<'home' | 'result'>('home');
  const [linkCode, setLinkCode] = useState(initialCode);

  // Offline outbox count
  const [pendingCount, setPendingCount] = useState(0);
  const refreshPending = useCallback(() => {
    void countOutbox()
      .then(setPendingCount)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    refreshPending();
    void flushOutbox().then(refreshPending);
    const onOutbox = () => refreshPending();
    const onOnline = () => {
      void flushOutbox().then(refreshPending);
    };
    window.addEventListener('pasli:outbox', onOutbox);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('pasli:outbox', onOutbox);
      window.removeEventListener('online', onOnline);
    };
  }, [refreshPending]);

  // Release the camera stream whenever we are away from the live preview.
  useEffect(() => {
    if (screen !== 'setup' && screen !== 'counting') cameraRef.current?.stopStream();
  }, [screen]);

  useEffect(
    () => () => {
      cameraRef.current?.dispose();
    },
    [],
  );

  const ensureCamera = useCallback((): CameraCapture | null => {
    if (cameraRef.current) return cameraRef.current;
    try {
      const cam = new CameraCapture();
      cameraRef.current = cam;
      setCamera(cam);
      return cam;
    } catch {
      return null;
    }
  }, []);

  const persistReading = useCallback(
    (payload: ReadingPayload) => {
      void submitReading(payload).then((res) => {
        if (!res.ok) console.warn('Pasli: reading was not saved', res.error);
        refreshPending();
      });
    },
    [refreshPending],
  );

  const resetAlertForOutcome = () => {
    setResultAlertId(null);
    setResultAlertQueued(false);
    setAlertError(null);
  };

  /** Apply the two-count decision rules to a measured rate and show the result. */
  const completeRateCount = useCallback(
    (args: {
      rate: number;
      method: CountMethod;
      source: ResultSource;
      analysis?: AnalysisResult;
      still?: string | null;
      practice: boolean;
    }) => {
      const sess = sessionRef.current;
      const ageBand = sess.ageBand;
      if (!ageBand) {
        setScreen('home');
        return;
      }
      const now = Date.now();
      const secondMinMs = args.practice ? PRACTICE_SECOND_COUNT_MS : SECOND_COUNT_MIN_MS;
      const prev = previousStillRelevant(sess.previous, now) ? sess.previous : null;
      const evaluation = evaluate({
        ageBand,
        rate: args.rate,
        dangerSigns: [],
        previous: prev,
        now,
        secondCountMinMs: secondMinMs,
      });
      const nextOutcome: ResultOutcome = {
        id: uuid(),
        createdAt: now,
        ageBand,
        method: args.method,
        rate: args.rate,
        evaluation,
        dangerSigns: [],
        analysis: args.analysis,
        still: args.still ?? null,
        practice: args.practice,
        source: args.source,
        previousRate: prev ? prev.rate : null,
        firstReading: evaluation.status === 'fast_confirmed' && prev?.reading ? prev.reading : null,
      };
      const payload = buildReadingPayload(nextOutcome, sess.familyId);
      // Keep the first fast count for the confirming count; otherwise the repeat resolves it.
      const nextPrevious: StoredPrevious | null = evaluation.needsSecondCount
        ? { rate: args.rate, at: now, wasFast: true, reading: payload }
        : null;
      persistReading(payload);
      addHistory({
        id: nextOutcome.id,
        at: now,
        ageBand,
        rate: args.rate,
        level: evaluation.level,
        method: args.method,
        practice: args.practice,
      });
      setSess((s) => ({ ...s, previous: nextPrevious }));
      setOutcome(nextOutcome);
      setResultAlertId(null);
      setResultAlertQueued(false);
      setAlertError(null);
      setScreen('result');
    },
    [persistReading, setSess],
  );

  /* ----------------------------- handlers ----------------------------- */

  const handlePickAge = (band: ResultOutcome['ageBand']) => {
    setSess((s) => ({ ...s, ageBand: band }));
    setDangerIndex(0);
    setScreen('danger');
  };

  const handleDangerAnswer = (sign: DangerSign, yes: boolean) => {
    const sess = sessionRef.current;
    const ageBand = sess.ageBand;
    if (!ageBand) {
      setScreen('age');
      return;
    }
    if (!yes) {
      if (dangerIndex + 1 >= DANGER_SIGNS.length) {
        const cam = ensureCamera();
        if (!cam) {
          setTapOrigin('setup');
          setScreen('tap');
          return;
        }
        setScreen('setup');
      } else {
        setDangerIndex(dangerIndex + 1);
      }
      return;
    }
    // Any danger sign is red immediately; no count is attempted.
    const now = Date.now();
    const evaluation = evaluate({ ageBand, rate: 0, dangerSigns: [sign], now });
    const dangerOutcome: ResultOutcome = {
      id: uuid(),
      createdAt: now,
      ageBand,
      method: 'none',
      rate: null,
      evaluation,
      dangerSigns: [sign],
      practice: false,
      source: 'danger',
      firstReading: null,
    };
    persistReading(buildReadingPayload(dangerOutcome, sess.familyId));
    addHistory({ id: dangerOutcome.id, at: now, ageBand, rate: null, level: 'red', method: 'none', practice: false });
    setOutcome(dangerOutcome);
    resetAlertForOutcome();
    setScreen('result');
  };

  const handleStartCounting = () => {
    setFromFile(false);
    setPracticeKind(null);
    setRunId((r) => r + 1);
    setScreen('counting');
  };

  /** Count from a video the parent recorded earlier (decoded on this phone, never uploaded). */
  const handleUseVideo = async (file: File) => {
    const cam = ensureCamera();
    if (!cam) return;
    try {
      await cam.startFile(file);
      videoFileRef.current = file;
      setVideoError(null);
      setPracticeKind(null);
      setFromFile(true);
      setRunId((r) => r + 1);
      setScreen('counting');
    } catch (err) {
      setVideoError(err instanceof Error && err.message === 'video_too_short' ? 'short' : 'unreadable');
    }
  };

  const handlePractice = (kind: 'normal' | 'fast') => {
    setFromFile(false);
    cameraRef.current?.stopStream();
    setPracticeKind(kind);
    setRunId((r) => r + 1);
    setScreen('counting');
  };

  const handleCountingComplete = (out: CountingOutput) => {
    setPracticeKind(null);
    if (!out.analysis || out.analysis.status !== 'ok' || out.analysis.rate === null) {
      setRefused({ analysis: out.analysis ?? FALLBACK_REFUSAL, practice: out.practice });
      setScreen('refused');
      return;
    }
    completeRateCount({
      rate: out.analysis.rate,
      method: 'camera',
      source: out.practice ? 'practice' : fromFile ? 'video' : 'camera',
      analysis: out.analysis,
      still: out.still,
      practice: out.practice,
    });
  };

  const handleTapComplete = (rate: number) => {
    completeRateCount({ rate, method: 'tap', source: 'tap', practice: false });
  };

  const openLink = (origin: 'home' | 'result') => {
    setLinkOrigin(origin);
    setLinkCode('');
    setScreen('link');
  };

  const closeLink = () => {
    if (linkOrigin === 'result' && outcome) {
      setScreen('result');
      return;
    }
    if (initialRoute === 'link' && onExitToHome) {
      onExitToHome();
      return;
    }
    setScreen('home');
  };

  const continueFromLink = () => {
    if (linkOrigin === 'result' && outcome && initialRoute !== 'link') {
      setScreen('result');
      return;
    }
    if (initialRoute === 'link' && onExitToHome) {
      onExitToHome();
      return;
    }
    setScreen('home');
  };

  const handleAlert = async () => {
    const current = outcome;
    if (!current || alertBusy) return;
    const sess = sessionRef.current;
    if (!sess.link) {
      setAlertError(t('result.noAsha'));
      return;
    }
    setAlertBusy(true);
    setAlertError(null);
    try {
      const id = uuid();
      const createdAt = Date.now();
      const readings: ReadingPayload[] = [];
      if (current.firstReading) readings.push(current.firstReading);
      readings.push(buildReadingPayload(current, sess.familyId));
      const payload: AlertCreatePayload = {
        id,
        familyId: sess.familyId,
        ageBand: current.ageBand,
        level: 'red',
        dangerSigns: current.dangerSigns,
        readings,
        consent: true,
        createdAt,
        practice: current.practice,
        parentPhone: sess.contacts.self && sess.contacts.self.length === 10 ? sess.contacts.self : undefined,
      };
      const res = await submitAlert(payload);
      refreshPending();
      if (!res.ok) {
        setAlertError(t('alert.notSent'));
        return;
      }
      setSess((s) => ({ ...s, lastAlert: { id, createdAt } }));
      setResultAlertId(id);
      setResultAlertQueued(res.queued);
      setAlertView({ id, queued: res.queued });
      setScreen('alertStatus');
    } catch (err) {
      console.warn('Pasli: alert was not sent', err);
      setAlertError(t('alert.notSent'));
    } finally {
      setAlertBusy(false);
    }
  };

  const linkElement = (
    <LinkScreen
      session={session}
      initialCode={linkCode}
      onLinked={(info) => setSess((s) => ({ ...s, link: info }))}
      onUnlinked={() => setSess((s) => ({ ...s, link: null }))}
      onContinue={continueFromLink}
      onContacts={(contacts) => setSess((s) => ({ ...s, contacts }))}
      onBack={closeLink}
    />
  );

  let content: ReactNode;
  switch (screen) {
    case 'age':
      content = <AgeScreen onPick={handlePickAge} onBack={() => setScreen('home')} />;
      break;

    case 'danger':
      content = (
        <DangerScreen index={dangerIndex} onAnswer={handleDangerAnswer} onBack={() => (dangerIndex > 0 ? setDangerIndex(dangerIndex - 1) : setScreen('age'))} />
      );
      break;

    case 'setup':
      content = camera ? (
        <SetupScreen
          camera={camera}
          onStart={handleStartCounting}
          onPractice={handlePractice}
          onUseVideo={(file) => void handleUseVideo(file)}
          videoError={videoError}
          onTapFallback={() => {
            setTapOrigin('setup');
            setScreen('tap');
          }}
          onBack={() => setScreen('home')}
        />
      ) : (
        <div className="screen">
          <div className="state-card">
            <span className="spinner" />
          </div>
        </div>
      );
      break;

    case 'counting':
      content = (
        <CountingScreen
          key={runId}
          camera={practiceKind ? null : camera}
          practice={practiceKind}
          onComplete={handleCountingComplete}
          onCancel={() => {
            setPracticeKind(null);
            setScreen('setup');
          }}
        />
      );
      break;

    case 'result':
      content = outcome ? (
        <ResultScreen
          outcome={outcome}
          link={session.link}
          alertId={resultAlertId}
          alertQueued={resultAlertQueued}
          alertBusy={alertBusy}
          alertError={alertError}
          onAlert={handleAlert}
          videoFile={outcome.source === 'video' ? videoFileRef.current : null}
          contacts={session.contacts}
          onSelfPhone={(self) => setSess((s) => ({ ...s, contacts: { ...s.contacts, self } }))}
          onOpenAlert={() => {
            if (resultAlertId) {
              setAlertView({ id: resultAlertId, queued: resultAlertQueued });
              setScreen('alertStatus');
            }
          }}
          onCountAgain={() => {
            // The confirming second count is for the same child: skip age and the checklist.
            const again = outcome?.evaluation.needsSecondCount && sessionRef.current.ageBand;
            if (again && ensureCamera()) setScreen('setup');
            else setScreen('age');
          }}
          onLink={() => openLink('result')}
          onHome={() => setScreen('home')}
        />
      ) : (
        <div className="screen">
          <div className="state-card">
            <button type="button" className="btn btn-primary" onClick={() => setScreen('home')}>
              {t('common.home')}
            </button>
          </div>
        </div>
      );
      break;

    case 'refused':
      content = refused ? (
        <RefusedScreen
          analysis={refused.analysis}
          practice={refused.practice}
          onRetry={() => setScreen('setup')}
          onTap={() => {
            setTapOrigin('refused');
            setScreen('tap');
          }}
          onHome={() => setScreen('home')}
        />
      ) : (
        <div className="screen">
          <HomeScreen
            session={session}
            pendingCount={pendingCount}
            onCount={() => setScreen('age')}
            onLink={() => openLink('home')}
            onAbout={() => setScreen('about')}
            onAlertStatus={(id) => {
              setAlertView({ id, queued: false });
              setScreen('alertStatus');
            }}
          />
        </div>
      );
      break;

    case 'tap':
      content = <TapScreen onComplete={handleTapComplete} onBack={() => setScreen(tapOrigin === 'refused' && refused ? 'refused' : 'setup')} />;
      break;

    case 'link':
      content = linkElement;
      break;

    case 'alertStatus':
      content = alertView ? (
        <AlertStatusScreen alertId={alertView.id} queuedInitial={alertView.queued} onHome={() => setScreen('home')} />
      ) : (
        <div className="screen">
          <HomeScreen
            session={session}
            pendingCount={pendingCount}
            onCount={() => setScreen('age')}
            onLink={() => openLink('home')}
            onAbout={() => setScreen('about')}
            onAlertStatus={(id) => {
              setAlertView({ id, queued: false });
              setScreen('alertStatus');
            }}
          />
        </div>
      );
      break;

    case 'about':
      content = <AboutScreen onBack={() => setScreen('home')} />;
      break;

    case 'home':
    default:
      content = (
        <HomeScreen
          session={session}
          pendingCount={pendingCount}
          onCount={() => setScreen('age')}
          onLink={() => openLink('home')}
          onAbout={() => setScreen('about')}
          onAlertStatus={(id) => {
            setAlertView({ id, queued: false });
            setScreen('alertStatus');
          }}
        />
      );
      break;
  }

  return <div className="app-shell">{content}</div>;
}
