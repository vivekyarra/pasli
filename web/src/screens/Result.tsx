import { useEffect, useState } from 'react';
import { resultShareText, shareResult } from '../share';
import { cleanPhone, type Contacts } from '../state';
import { useI18n, mmss } from '../i18n';
import { TopBar, LangToggle, PracticeBadge, Disclaimer, PlayButton } from '../components/Chrome';
import { Icon } from '../components/Illustrations';
import { Waveform } from '../components/Waveform';
import { HeatOverlay } from '../components/HeatOverlay';
import { levelColor, type ResultOutcome } from '../flow';
import { pickName } from '../api/names';
import type { LinkInfo } from '../api/types';
import type { DangerSign } from '../decision/rules';
import { playVoice, stopVoice } from '../voice';


function waitText(ms: number, t: (k: string) => string): string {
  const sec = Math.ceil(Math.max(0, ms) / 1000);
  if (sec < 60) return `${sec} ${t('common.sec')}`;
  return `${Math.ceil(sec / 60)} ${t('common.min')}`;
}

export function ResultScreen({
  outcome,
  link,
  alertId,
  alertQueued,
  alertBusy,
  alertError,
  onAlert,
  onOpenAlert,
  videoFile,
  contacts,
  onSelfPhone,
  onCountAgain,
  onLink,
  onHome,
}: {
  outcome: ResultOutcome;
  link: LinkInfo | null;
  alertId: string | null;
  alertQueued: boolean;
  alertBusy: boolean;
  alertError: string | null;
  onAlert: () => Promise<void>;
  onOpenAlert: () => void;
  /** the clip this count was made from, when it came from a chosen video */
  videoFile?: File | null;
  /** numbers the parent saved; used for one-tap message and call on a red result */
  contacts?: Contacts;
  onSelfPhone?: (phone: string) => void;
  onCountAgain: () => void;
  onLink: () => void;
  onHome: () => void;
}) {
  const { t, lang } = useI18n();
  const { level, status, cutoffBpm, voice, needsSecondCount } = outcome.evaluation;
  const [now, setNow] = useState(() => Date.now());

  // Voice line plays as soon as the result appears; tapping replay repeats it.
  useEffect(() => {
    playVoice(voice, lang);
    return () => stopVoice();
  }, [voice, lang]);

  const showCountdown = level === 'yellow' && needsSecondCount;
  useEffect(() => {
    if (!showCountdown) return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [showCountdown]);

  const deadline = outcome.createdAt + outcome.evaluation.waitMs;
  const remainingMs = showCountdown ? Math.max(0, deadline - now) : 0;

  let titleKey = 'result.title.green';
  if (status === 'danger_sign') titleKey = 'result.title.danger';
  else if (level === 'red') titleKey = 'result.title.red';
  else if (level === 'yellow') titleKey = 'result.title.yellow';

  let nextText: string;
  if (level === 'green') {
    nextText = t('result.next.green');
  } else if (level === 'red') {
    nextText = status === 'danger_sign' ? t('result.next.danger') : t('result.next.red');
  } else if (status === 'fast_first') {
    nextText = t('result.next.yellow_fast_first', { wait: waitText(outcome.evaluation.waitMs, t) });
  } else if (status === 'fast_too_soon') {
    nextText = t('result.next.yellow_too_soon', { wait: waitText(outcome.evaluation.waitMs, t) });
  } else if (outcome.previousRate !== null && outcome.previousRate !== undefined) {
    nextText = t('result.next.yellow_borderline_after');
  } else {
    nextText = t('result.next.yellow_borderline');
  }

  const sourceLabel =
    outcome.source === 'danger'
      ? t('result.source.danger')
      : outcome.source === 'tap'
        ? t('result.source.tap')
        : outcome.source === 'video'
          ? t('result.source.video')
          : outcome.practice
          ? t('result.source.practice')
          : t('result.source.camera');

  const ashaName = link ? pickName({ name: link.ashaName, nameHi: link.ashaNameHi }, lang) : '';

  // For the alert CTA, an existing alert for this outcome switches to "see status".
  const hasAlert = !!alertId;
  const red = level === 'red';
  const analysis = outcome.analysis;
  const saved = [
    { key: 'asha', label: t('result.contactAsha'), phone: contacts?.asha ?? '' },
    { key: 'anm', label: t('result.contactAnm'), phone: contacts?.anm ?? '' },
  ].filter((c) => c.phone.length === 10);
  const contactText = encodeURIComponent(resultShareText(outcome, t, lang === 'hi' ? 'hi-IN' : 'en-IN'));
  const [includeVideo, setIncludeVideo] = useState(false);
  const [shareState, setShareState] = useState<'idle' | 'busy' | 'saved'>('idle');
  const handleShare = async () => {
    if (shareState === 'busy') return;
    setShareState('busy');
    try {
      const done = await shareResult(outcome, t, lang === 'hi' ? 'hi-IN' : 'en-IN', includeVideo ? videoFile : null);
      setShareState(done === 'saved' ? 'saved' : 'idle');
      if (done === 'saved') window.setTimeout(() => setShareState('idle'), 2400);
    } catch {
      setShareState('idle');
    }
  };

  return (
    <div className={`screen result-screen level-${level}`}>
      <TopBar onBack={onHome} right={<LangToggle />} />

      {outcome.practice && <PracticeBadge label={t('result.practiceBanner')} />}

      <section className={`result-hero level-${level}`}>
        <div className="result-glow" aria-hidden="true" />
        <span className="result-source">
          <Icon name={outcome.method === 'tap' ? 'hand' : outcome.method === 'none' ? 'warning' : 'wave'} size={15} />
          {sourceLabel}
        </span>
        <div className="result-orbit" aria-hidden="true">
          <span className="orbit-ring r1" />
          <span className="orbit-ring r2" />
          <span className="result-badge">
            <Icon name={level === 'green' ? 'check' : level === 'yellow' ? 'clock' : 'bell'} size={34} strokeWidth={2.4} />
          </span>
        </div>
        <h1 className="result-title">{t(titleKey)}</h1>

        {outcome.rate !== null ? (
          <div className="result-rate">
            <span className="rate-num">{outcome.rate}</span>
            <span className="rate-unit">{t('result.bpm')}</span>
          </div>
        ) : (
          <div className="result-norate">{t('result.noRate')}</div>
        )}

        <p className="result-cutoff">{t('result.cutoff', { n: cutoffBpm })}</p>
        <PlayButton onClick={() => playVoice(voice, lang)} label={t('result.voiceReplay')} />
      </section>

      <div className="result-next">
        <Icon name="arrowRight" size={18} />
        <p>{nextText}</p>
      </div>

      {outcome.dangerSigns.length > 0 && (
        <div className="result-signs">
          <span className="eyebrow">{t('result.dangerList')}</span>
          <div className="pill-row">
            {outcome.dangerSigns.map((s: DangerSign) => (
              <span key={s} className="pill pill--red">
                {t(`danger.${s}.short`)}
              </span>
            ))}
          </div>
        </div>
      )}

      {outcome.previousRate !== null && outcome.previousRate !== undefined && status === 'normal' && (
        <p className="result-note">
          <Icon name="refresh" size={15} /> {t('result.firstNote', { rate: outcome.previousRate })}
        </p>
      )}

      {red && (
        <section className="result-alert-card">
          {hasAlert ? (
            <button
              type="button"
              className={`btn btn-lg ${alertQueued ? 'btn-tonal' : 'btn-danger'}`}
              onClick={onOpenAlert}
            >
              <Icon name={alertQueued ? 'clock' : 'check'} size={22} />
              <span>{alertQueued ? t('result.alertQueued') : t('result.alertSent')}</span>
            </button>
          ) : link ? (
            <>
              <label className="field self-phone">
                <span className="field-label">{t('result.yourPhone')}</span>
                <input
                  className="text-input"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel-national"
                  placeholder="98765 43210"
                  value={contacts?.self ?? ''}
                  onChange={(e) => onSelfPhone?.(cleanPhone(e.target.value))}
                />
              </label>
              <p className="consent-line">
                <Icon name="shield" size={15} />
                <span>{t('result.consent')}</span>
              </p>
              <button type="button" className="btn btn-danger btn-lg" disabled={alertBusy} onClick={() => void onAlert()}>
                <Icon name="bell" size={22} />
                <span>{alertBusy ? t('common.loading') : t('result.alertAsha')}</span>
              </button>
              <p className="alert-recipient">{ashaName}</p>
            </>
          ) : saved.length > 0 ? null : (
            <>
              <div className="error-box" role="alert">
                <Icon name="warning" size={18} />
                <span>{t('result.noAsha')}</span>
              </div>
              <button type="button" className="btn btn-primary btn-lg" onClick={onLink}>
                <Icon name="user" size={20} />
                <span>{t('result.linkNow')}</span>
              </button>
            </>
          )}

          {alertError && (
            <div className="error-box" role="alert">
              <Icon name="warning" size={18} />
              <span>{alertError}</span>
            </div>
          )}

          {saved.map((c) => (
            <div key={c.key} className="contact-row">
              <span className="contact-name">{c.label}</span>
              <a
                className="btn btn-danger"
                href={`https://wa.me/91${c.phone}?text=${contactText}`}
                target="_blank"
                rel="noreferrer"
              >
                <Icon name="upload" size={18} />
                <span>{t('result.message')}</span>
              </a>
              <a className="btn btn-tonal" href={`tel:+91${c.phone}`}>
                <Icon name="phone" size={18} />
                <span>{t('result.call')}</span>
              </a>
            </div>
          ))}

          <a className="btn btn-ghost btn-lg" href="tel:108">
            <Icon name="phone" size={20} />
            <span>{t('result.call108')}</span>
          </a>
        </section>
      )}

      {level === 'yellow' && (
        <div className="result-actions">
          {needsSecondCount ? (
            <button
              type="button"
              className="btn btn-primary btn-lg"
              disabled={remainingMs > 0}
              onClick={onCountAgain}
            >
              <Icon name={remainingMs > 0 ? 'clock' : 'refresh'} size={22} />
              <span>
                {remainingMs > 0 ? t('result.repeat', { t: mmss(remainingMs / 1000) }) : t('result.repeatReady')}
              </span>
            </button>
          ) : (
            <button type="button" className="btn btn-primary btn-lg" onClick={onCountAgain}>
              <Icon name="refresh" size={22} />
              <span>{t('result.countAgain')}</span>
            </button>
          )}
        </div>
      )}

      {analysis && (
        <details className="viz-details">
          <summary>
            <Icon name="wave" size={16} />
            {t('result.details')}
          </summary>
          <section className="viz-card">
            <Waveform data={analysis.waveform} height={86} color={levelColor(level)} />
          </section>
          {analysis.heatmap && analysis.heatmap.length >= 192 && (
            <section className="viz-card">
              <div className="heat-wrap">
                <HeatOverlay heatmap={analysis.heatmap} still={outcome.still} className="heat-result" />
              </div>
            </section>
          )}
        </details>
      )}

      <section className="share-card">
        <button type="button" className="btn btn-tonal btn-lg" disabled={shareState === 'busy'} onClick={() => void handleShare()}>
          <Icon name={shareState === 'saved' ? 'check' : 'upload'} size={20} />
          <span>{shareState === 'saved' ? t('result.shareSaved') : t('result.share')}</span>
        </button>
        {videoFile && (
          <label className="share-video">
            <input type="checkbox" checked={includeVideo} onChange={(e) => setIncludeVideo(e.target.checked)} />
            <span>{t('result.includeVideo')}</span>
          </label>
        )}
      </section>

      <div className="result-footer">
        {(level === 'green' || level === 'yellow') && (
          <button type="button" className="btn btn-ghost btn-lg" onClick={onHome}>
            <Icon name="arrowLeft" size={20} />
            <span>{t('common.home')}</span>
          </button>
        )}
        {red && !hasAlert && (
          <button type="button" className="btn btn-ghost btn-lg" onClick={onCountAgain}>
            <Icon name="refresh" size={20} />
            <span>{t('result.countAgain')}</span>
          </button>
        )}
        {red && hasAlert && (
          <button type="button" className="btn btn-ghost btn-lg" onClick={onHome}>
            <Icon name="arrowLeft" size={20} />
            <span>{t('common.home')}</span>
          </button>
        )}
      </div>

      <Disclaimer />
    </div>
  );
}
