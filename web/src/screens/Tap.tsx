import { useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { TopBar, Disclaimer } from '../components/Chrome';
import { Icon } from '../components/Illustrations';
import { analyseTaps } from '../counter/tap';
import { CONFIG } from '../config';
import type { TapResult, TapStatus } from '../counter/tap';

function median(v: number[]): number | null {
  if (!v.length) return null;
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function TapScreen({
  onComplete,
  onBack,
}: {
  onComplete: (rate: number, info: TapResult) => void;
  onBack: () => void;
}) {
  const { t } = useI18n();
  const cfg = CONFIG.tap;
  const [taps, setTaps] = useState<number[]>([]);
  const [error, setError] = useState<TapStatus | null>(null);
  const [ripple, setRipple] = useState(0);
  const lastTapRef = useRef(0);

  const addTap = () => {
    const now = performance.now();
    // Guard against duplicate pointer/click events landing on the same tap.
    if (now - lastTapRef.current < 100) return;
    lastTapRef.current = now;
    setTaps((prev) => [...prev, now]);
    setRipple((r) => r + 1);
    setError(null);
    try {
      navigator.vibrate?.(8);
    } catch {
      /* ignore */
    }
  };

  const intervals: number[] = [];
  for (let i = 1; i < taps.length; i++) intervals.push(taps[i] - taps[i - 1]);
  const med = median(intervals);
  const need = Math.max(0, cfg.minTaps - taps.length);

  const finish = () => {
    const res = analyseTaps(taps, cfg);
    if (res.status === 'ok' && res.rate !== null) {
      onComplete(res.rate, res);
      return;
    }
    setError(res.status);
    if (res.status === 'inconsistent' || res.status === 'implausible') setTaps([]);
  };

  const restart = () => {
    setTaps([]);
    setError(null);
  };

  return (
    <div className="screen tap-screen">
      <TopBar title={t('tap.title')} onBack={onBack} />
      <p className="tap-lead">{t('tap.lead')}</p>

      <button
        type="button"
        className="tap-pad"
        onPointerDown={(e) => {
          e.preventDefault();
          addTap();
        }}
        onKeyDown={(e) => {
          if (e.key === ' ' || e.key === 'Enter') {
            e.preventDefault();
            addTap();
          }
        }}
        aria-label={t('tap.padLabel')}
      >
        <span className="tap-ring" aria-hidden="true" />
        <span key={ripple} className="tap-ripple" aria-hidden="true" />
        <span className="tap-count">{taps.length}</span>
        <span className="tap-pad-label">{t('tap.padLabel')}</span>
        <span className="tap-need">
          {need > 0 ? t('tap.needMore', { n: need }) : t('tap.hint', { n: cfg.minTaps })}
        </span>
      </button>

      <div className="tap-meta">
        <span className="chip chip--muted">
          <Icon name="hand" size={14} /> {t('tap.taps', { n: taps.length })}
        </span>
        {med !== null && (
          <span className="chip chip--muted">
            <Icon name="clock" size={14} /> {t('tap.median', { ms: Math.round(med) })}
          </span>
        )}
      </div>

      {error && (
        <div className="error-box" role="alert">
          <Icon name="warning" size={18} />
          <span>
            {error === 'inconsistent'
              ? t('tap.inconsistent')
              : error === 'implausible'
                ? t('tap.implausible')
                : error === 'too_short'
                  ? t('tap.tooShort')
                  : t('tap.tooFew', { n: cfg.minTaps })}
          </span>
        </div>
      )}

      <div className="tap-actions">
        <button type="button" className="btn btn-ghost" disabled={!taps.length} onClick={() => setTaps((p) => p.slice(0, -1))}>
          {t('tap.undo')}
        </button>
        <button type="button" className="btn btn-ghost" disabled={!taps.length} onClick={restart}>
          {t('tap.restart')}
        </button>
      </div>

      <button type="button" className="btn btn-primary btn-lg tap-done" disabled={taps.length < cfg.minTaps} onClick={finish}>
        <Icon name="check" size={24} />
        <span>{t('tap.done')}</span>
      </button>

      <Disclaimer />
    </div>
  );
}
