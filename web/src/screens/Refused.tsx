import { useEffect } from 'react';
import { useI18n } from '../i18n';
import { TopBar, PracticeBadge, Disclaimer } from '../components/Chrome';
import { Icon, RefusalArt } from '../components/Illustrations';
import { playVoice, stopVoice } from '../voice';
import type { AnalysisResult } from '../counter/dsp';

export function RefusedScreen({
  analysis,
  practice,
  onRetry,
  onTap,
  onHome,
}: {
  analysis: AnalysisResult;
  practice: boolean;
  onRetry: () => void;
  onTap: () => void;
  onHome: () => void;
}) {
  const { t, lang } = useI18n();
  const reason = analysis.reason ?? 'unknown';

  useEffect(() => {
    playVoice('refused', lang);
    return () => stopVoice();
  }, [lang]);

  return (
    <div className="screen refused-screen">
      <TopBar onBack={onHome} />
      {practice && <PracticeBadge label={t('refused.practice')} />}
      <div className="refused-main">
        <RefusalArt reason={reason} />
        <h1 className="h1">{t('refused.title')}</h1>
        <p className="refused-reason">{t(`refused.reason.${reason}`)}</p>
        <p className="refused-noguess">
          <Icon name="shield" size={15} /> {t('refused.noGuess')}
        </p>
      </div>

      <div className="stack">
        <button type="button" className="btn btn-primary btn-lg" onClick={onRetry}>
          <Icon name="refresh" size={22} />
          <span>{t('refused.retry')}</span>
        </button>
        <button type="button" className="btn btn-tonal btn-lg btn-with-sub" onClick={onTap}>
          <Icon name="hand" size={24} />
          <span className="btn-sub-text">
            <strong>{t('refused.tap')}</strong>
            <small>{t('refused.tapHint')}</small>
          </span>
          <Icon name="arrowRight" size={20} />
        </button>
      </div>

      <details className="tech-details">
        <summary>{t('refused.why')}</summary>
        <ul>
          {analysis.checks.map((c) => (
            <li key={c.name} className={c.passed ? 'ok' : 'bad'}>
              <span aria-hidden="true">{c.passed ? '✓' : '✕'}</span>
              <code>{c.name}</code>
              <em>{c.detail}</em>
            </li>
          ))}
        </ul>
      </details>

      <Disclaimer />
    </div>
  );
}
