import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n, mmss, formatTime } from '../i18n';
import { TopBar, LangToggle, Disclaimer } from '../components/Chrome';
import { Icon } from '../components/Illustrations';
import { ProgressRing } from '../components/ProgressRing';
import { api, apiMode, flushOutbox } from '../api/client';
import { ApiError, type AlertStatusResponse } from '../api/types';
import { pickAnmName, pickName, pickPhcName } from '../api/names';

type LoadError = 'sending' | 'not_found' | null;

export function AlertStatusScreen({
  alertId,
  queuedInitial = false,
  onHome,
}: {
  alertId: string;
  queuedInitial?: boolean;
  onHome: () => void;
}) {
  const { t, lang } = useI18n();
  const [info, setInfo] = useState<AlertStatusResponse | null>(null);
  const [error, setError] = useState<LoadError>(null);
  const [now, setNow] = useState(() => Date.now());
  const [retrying, setRetrying] = useState(false);
  const queuedRef = useRef(queuedInitial);
  const hasInfoRef = useRef(false);

  const load = useCallback(async () => {
    try {
      const res = await api.getAlertStatus(alertId);
      hasInfoRef.current = true;
      queuedRef.current = false;
      setInfo(res);
      setError(null);
    } catch (err) {
      if (hasInfoRef.current) return; // keep showing the last known status on a blip
      if (err instanceof ApiError && err.code === 'not_found' && !queuedRef.current) {
        setError('not_found');
      } else {
        setError('sending');
      }
    }
  }, [alertId]);

  // Reset when the alert changes.
  useEffect(() => {
    hasInfoRef.current = false;
    queuedRef.current = queuedInitial;
    setInfo(null);
    setError(null);
    void load();
  }, [alertId, queuedInitial, load]);

  // Poll once a second until the alert is answered; also tick the countdown.
  useEffect(() => {
    const poll = window.setInterval(() => {
      void load();
    }, 1000);
    const tick = window.setInterval(() => setNow(Date.now()), 500);
    const onOutbox = () => void load();
    window.addEventListener('pasli:outbox', onOutbox);
    return () => {
      window.clearInterval(poll);
      window.clearInterval(tick);
      window.removeEventListener('pasli:outbox', onOutbox);
    };
  }, [load]);

  const retrySend = async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      await flushOutbox();
      queuedRef.current = false;
      await load();
    } finally {
      setRetrying(false);
    }
  };

  if (!info) {
    return (
      <div className="screen alert-screen">
        <TopBar title={t('alert.title')} onBack={onHome} right={<LangToggle />} />
        {error === 'not_found' ? (
          <div className="state-card">
            <div className="state-icon amber">
              <Icon name="warning" size={34} />
            </div>
            <h1 className="h1">{t('alert.notSent')}</h1>
            <div className="stack">
              <button type="button" className="btn btn-primary btn-lg" onClick={() => void load()}>
                <Icon name="refresh" size={22} />
                <span>{t('alert.sendRetry')}</span>
              </button>
              <button type="button" className="btn btn-ghost btn-lg" onClick={onHome}>
                {t('alert.goHome')}
              </button>
            </div>
          </div>
        ) : error === 'sending' ? (
          <div className="state-card">
            <div className="state-icon amber pulse">
              <Icon name="clock" size={34} />
            </div>
            <h1 className="h1">{t('alert.title')}</h1>
            <p className="sub">{t('alert.queued')}</p>
            <div className="stack">
              <button type="button" className="btn btn-primary btn-lg" disabled={retrying} onClick={() => void retrySend()}>
                <Icon name="refresh" size={22} />
                <span>{retrying ? t('common.loading') : t('alert.sendRetry')}</span>
              </button>
              <button type="button" className="btn btn-ghost btn-lg" onClick={onHome}>
                {t('alert.goHome')}
              </button>
            </div>
          </div>
        ) : (
          <div className="state-card">
            <span className="spinner" />
            <p className="sub">{t('common.loading')}</p>
          </div>
        )}
        <Disclaimer />
      </div>
    );
  }

  const status = info.status;
  const ashaName = pickName({ name: info.ashaName, nameHi: info.ashaNameHi }, lang);
  const anmName = pickAnmName({ anmName: info.anmName, anmNameHi: info.anmNameHi }, lang);
  const phcName = pickPhcName({ phcName: info.phcName, phcNameHi: info.phcNameHi }, lang);
  const ackBy = !info.ackBy || info.ackBy === info.ashaName ? ashaName : info.ackBy === info.anmName ? anmName : info.ackBy;

  const counting = status === 'notified_asha' || status === 'escalated_anm';
  const deadline = status === 'escalated_anm' ? info.anmDeadline : info.ackDeadline;
  const total = status === 'escalated_anm' ? info.anmDeadline - info.ackDeadline : info.ackDeadline - info.createdAt;
  const leftMs = Math.max(0, deadline - now);
  const frac = Math.min(1, Math.max(0, leftMs / Math.max(1, total)));
  const timerColor = status === 'escalated_anm' ? '#fb923c' : '#fbbf24';

  const badgeIcon = status === 'acknowledged' ? 'check' : status === 'unanswered' ? 'phone' : status === 'escalated_anm' ? 'warning' : 'bell';
  const tone = status === 'acknowledged' ? 'ok' : status === 'notified_asha' ? 'amber' : 'red';
  const signsText = info.dangerSigns.map((s) => t(`danger.${s}.short`)).join(', ');

  let heroTitle: string;
  if (status === 'acknowledged') heroTitle = t('alert.seen', { name: ackBy });
  else if (status === 'escalated_anm') heroTitle = t('asha.status.escalated_anm');
  else if (status === 'unanswered') heroTitle = t('alert.unanswered');
  else heroTitle = t('alert.sent');

  return (
    <div className={`screen alert-screen tone-${tone}`}>
      <TopBar title={t('alert.title')} onBack={onHome} right={<LangToggle />} />

      <section className={`alert-hero tone-${tone}`}>
        <div className="alert-glow" aria-hidden="true" />
        <span className="eyebrow">{t('alert.level', { age: t(`age.${info.ageBand}`) })}</span>
        <div className={`alert-beacon tone-${tone}${status === 'notified_asha' || status === 'escalated_anm' ? ' is-live' : ''}`}>
          <Icon name={badgeIcon} size={32} strokeWidth={2.4} />
        </div>
        <h1 className="alert-title">{heroTitle}</h1>

        {status === 'notified_asha' && (
          <p className="alert-line">{t('alert.waiting', { name: ashaName })}</p>
        )}
        {status === 'acknowledged' && (
          <p className="alert-line">
            {info.ackAt ? t('alert.seenAt', { time: formatTime(info.ackAt, lang) }) : ashaName}
          </p>
        )}
        {status === 'escalated_anm' && (
          <p className="alert-line">{t('alert.escalated', { name: ashaName, anm: anmName })}</p>
        )}
        {status === 'unanswered' && <p className="alert-line">{t('alert.unanswered')}</p>}

        {counting && (
          <div className="alert-count">
            <ProgressRing progress={frac} size={168} stroke={11} color={timerColor} track="rgba(148,163,184,.16)">
              <div className="countdown-num">{mmss(leftMs / 1000)}</div>
            </ProgressRing>
            <p className="countdown-caption">{t('alert.left', { t: mmss(leftMs / 1000) })}</p>
          </div>
        )}

        {(status === 'escalated_anm' || status === 'unanswered') && (
          <a className="btn btn-danger btn-lg alert-call" href="tel:108">
            <Icon name="phone" size={24} />
            <span>{t('alert.call108')}</span>
          </a>
        )}
      </section>

      {info.outcome && (
        <div className="alert-outcome">
          <span className="eyebrow">{t('alert.outcomeTitle')}</span>
          <p>
            <Icon name="check" size={18} />
            <span>{t('alert.outcome', { name: ackBy, outcome: t(`outcome.${info.outcome}`) })}</span>
          </p>
        </div>
      )}

      <section className="alert-facts">
        <div className="fact">
          <Icon name={info.dangerSigns.length ? 'warning' : 'shield'} size={18} />
          <span>{info.dangerSigns.length ? t('alert.checklist', { signs: signsText }) : t('alert.noDanger')}</span>
        </div>
        {(status === 'escalated_anm' || status === 'unanswered') && (
          <div className="fact">
            <Icon name="pin" size={18} />
            <span>{t('alert.phc', { name: phcName })}</span>
          </div>
        )}
        <div className="fact fact--muted">
          <Icon name="clock" size={18} />
          <span>{t('alert.asOf')}</span>
        </div>
      </section>

      <section className="timeline-card">
        <ol className="timeline">
          <li className="done">
            <span className="tl-dot">
              <Icon name="check" size={13} strokeWidth={3} />
            </span>
            <div className="tl-body">
              <strong>{t('alert.title')}</strong>
              <small>
                {ashaName} • {formatTime(info.createdAt, lang)}
              </small>
            </div>
          </li>
          <li className={info.ackAt ? 'done' : status === 'notified_asha' ? 'active' : 'missed'}>
            <span className="tl-dot">
              <Icon name={info.ackAt ? 'check' : 'clock'} size={13} strokeWidth={3} />
            </span>
            <div className="tl-body">
              <strong>{t('asha.status.acknowledged')}</strong>
              <small>
                {info.ackAt
                  ? `${ackBy} • ${formatTime(info.ackAt, lang)}`
                  : status === 'notified_asha'
                    ? t('alert.waiting', { name: ashaName })
                    : t('alert.timeoutNote', { sec: info.ackWindowSec })}
              </small>
            </div>
          </li>
          <li className={status === 'escalated_anm' || status === 'unanswered' ? 'done' : 'pending'}>
            <span className="tl-dot">
              <Icon name={status === 'escalated_anm' || status === 'unanswered' ? 'check' : 'clock'} size={13} strokeWidth={3} />
            </span>
            <div className="tl-body">
              <strong>{t('asha.status.escalated_anm')}</strong>
              <small>{t('asha.anm', { name: anmName, phone: info.anmPhone })}</small>
            </div>
          </li>
          <li className={status === 'unanswered' ? 'active urgent' : 'pending'}>
            <span className="tl-dot">
              <Icon name="phone" size={13} strokeWidth={3} />
            </span>
            <div className="tl-body">
              <strong>{t('alert.call108')}</strong>
              <small>{t('alert.phc', { name: phcName })}</small>
            </div>
          </li>
        </ol>
      </section>

      <div className="stack">
        {apiMode === 'local' && (
          <button type="button" className="btn btn-tonal btn-lg" onClick={() => (window.location.hash = '#/asha/login')}>
            <Icon name="bell" size={20} />
            <span>{t('alert.openAsha')}</span>
          </button>
        )}
        <button type="button" className="btn btn-ghost btn-lg" onClick={onHome}>
          <Icon name="arrowLeft" size={20} />
          <span>{t('alert.goHome')}</span>
        </button>
      </div>

      {apiMode === 'local' && info.escalationMode === 'fast' && (
        <p className="footnote center">{t('alert.timeoutNote', { sec: info.ackWindowSec })}</p>
      )}
      <Disclaimer />
    </div>
  );
}
