import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { useI18n, agoLabel, formatTime } from '../i18n';
import { TopBar, LangToggle, PracticeBadge, Disclaimer } from '../components/Chrome';
import { Icon } from '../components/Illustrations';
import { Waveform } from '../components/Waveform';
import { HeatOverlay } from '../components/HeatOverlay';
import { api, apiMode } from '../api/client';
import {
  ApiError,
  OUTCOMES,
  type AlertRecord,
  type AlertStatus,
  type AshaDashboard,
  type AshaProfile,
  type FollowUpRecord,
  type Outcome,
  type ReadingPayload,
} from '../api/types';
import { pickAnmName, pickName, pickPhcName, pickVillage } from '../api/names';
import type { DangerSign } from '../decision/rules';
import { dueDayDelta } from '../state';
import { levelColor, qualityLabelKey } from '../flow';

type TFn = (key: string, vars?: Record<string, string | number>) => string;
type Tone = 'amber' | 'ok' | 'orange' | 'red';

function isUnauthorized(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 401 || err.code === 'unauthorized');
}

function statusTone(status: AlertStatus): Tone {
  if (status === 'acknowledged') return 'ok';
  if (status === 'notified_asha') return 'amber';
  if (status === 'escalated_anm') return 'orange';
  return 'red';
}

function countsText(readings: ReadingPayload[], t: TFn): string {
  const rates = readings.map((r) => r.rate).filter((r): r is number => r !== null && r !== undefined);
  if (rates.length === 0) return t('asha.noCount');
  if (rates.length >= 2) return t('asha.counts', { a: rates[0], b: rates[1] });
  return t('asha.singleCount', { a: rates[0] });
}

function signsText(signs: DangerSign[], t: TFn): string {
  return signs.map((s) => t(`danger.${s}.short`)).join(', ');
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the legacy path */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Shared ASHA pieces                                                   */
/* ------------------------------------------------------------------ */

function AlertCard({ alert, onOpen }: { alert: AlertRecord; onOpen: (id: string) => void }) {
  const { t, lang } = useI18n();
  const tone = statusTone(alert.status);
  return (
    <button type="button" className={`alert-item tone-${tone}`} onClick={() => onOpen(alert.id)}>
      <span className="alert-item-rail" aria-hidden="true" />
      <span className="alert-item-body">
        <span className="alert-item-top">
          <span className={`status-chip status-${alert.status}`}>{t(`asha.status.${alert.status}`)}</span>
          <small className="alert-item-ago">{agoLabel(alert.createdAt, lang, t)}</small>
        </span>
        <strong className="alert-item-title">{t(`age.${alert.ageBand}`)}</strong>
        <span className="alert-item-counts">{countsText(alert.readings, t)}</span>
        <small className="alert-item-signs">
          {alert.dangerSigns.length
            ? t('asha.danger', { signs: signsText(alert.dangerSigns, t) })
            : t('asha.noDanger')}
        </small>
        {alert.status === 'unanswered' && <small className="alert-item-warn">{t('asha.unansweredNote')}</small>}
        {alert.outcome && (
          <small className="alert-item-outcome">
            <Icon name="check" size={13} /> {t('asha.outcomeRecorded', { outcome: t(`outcome.${alert.outcome}`) })}
          </small>
        )}
      </span>
      <span className="alert-item-chevron" aria-hidden="true">
        <Icon name="arrowRight" size={20} />
      </span>
    </button>
  );
}

function FollowCard({
  f,
  now,
  onOpen,
}: {
  f: FollowUpRecord;
  now: number;
  onOpen: ((id: string) => void) | null;
}) {
  const { t, lang } = useI18n();
  const delta = dueDayDelta(f.dueAt, now);
  const dueLabel = delta === 0 ? t('asha.dueToday') : delta > 0 ? t('asha.overdue', { n: delta }) : t('asha.dueIn', { n: -delta });
  const done = f.status === 'done';
  return (
    <button
      type="button"
      className={`follow-card${done ? ' is-done' : ''}${delta > 0 && !done ? ' is-late' : ''}`}
      disabled={!onOpen}
      onClick={() => {
        if (f.alertId && onOpen) onOpen(f.alertId);
      }}
    >
      <span className={`follow-dot level-${f.level}`} aria-hidden="true" />
      <span className="follow-body">
        <span className="follow-top">
          <strong>{t('asha.recheck')}</strong>
          <small>{t(`age.${f.ageBand}`)}</small>
        </span>
        <span className="follow-meta">
          <span className={`due-label${delta > 0 && !done ? ' late' : ''}${done ? ' ok' : ''}`}>{dueLabel}</span>
          <span className="follow-dot-sep" aria-hidden="true">•</span>
          <span>{f.dueDate}</span>
          <span className="follow-dot-sep" aria-hidden="true">•</span>
          <span>{done ? t('asha.followDone') : t('asha.followPending')}</span>
        </span>
        <small className="follow-family">{t('asha.family', { id: f.familyId })}</small>
        {f.outcome && (
          <small className="follow-outcome">
            <Icon name="check" size={13} /> {t('asha.outcomeRecorded', { outcome: t(`outcome.${f.outcome}`) })}
          </small>
        )}
        {done && f.outcomeAt && <small>{formatTime(f.outcomeAt, lang)}</small>}
      </span>
      {onOpen && f.alertId && (
        <span className="alert-item-chevron" aria-hidden="true">
          <Icon name="arrowRight" size={18} />
        </span>
      )}
    </button>
  );
}

function ShareCard({ profile }: { profile: AshaProfile }) {
  const { t } = useI18n();
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);
  const link = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return `${window.location.origin}${window.location.pathname}#/link?code=${encodeURIComponent(profile.code)}`;
  }, [profile.code]);

  useEffect(() => {
    let alive = true;
    QRCode.toDataURL(link, {
      width: 460,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0b1220', light: '#f8fafc' },
    })
      .then((url) => {
        if (alive) setQr(url);
      })
      .catch(() => {
        if (alive) setQr(null);
      });
    return () => {
      alive = false;
    };
  }, [link]);

  const copy = async (what: 'code' | 'link') => {
    const ok = await copyText(what === 'code' ? profile.code : link);
    if (!ok) return;
    setCopied(what);
    window.setTimeout(() => setCopied((c) => (c === what ? null : c)), 1800);
  };

  return (
    <section className="share-card">
      <h2 className="section-title">{t('asha.shareTitle')}</h2>
      <p className="sub">{t('asha.shareHint')}</p>
      <div className="qr-wrap">{qr ? <img className="qr-img" src={qr} alt={`${profile.code} QR`} /> : <span className="spinner" />}</div>
      <div className="share-code" aria-label={t('link.code')}>
        {profile.code}
      </div>
      <div className="share-actions">
        <button type="button" className="btn btn-tonal" onClick={() => void copy('code')}>
          <Icon name={copied === 'code' ? 'check' : 'copy'} size={18} />
          <span>{copied === 'code' ? t('asha.copied') : t('asha.copyCode')}</span>
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => void copy('link')}>
          <Icon name={copied === 'link' ? 'check' : 'qr'} size={18} />
          <span>{copied === 'link' ? t('asha.copied') : t('asha.copyLink')}</span>
        </button>
      </div>
      <p className="share-link" title={link}>
        {link}
      </p>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Dashboard                                                            */
/* ------------------------------------------------------------------ */

export function AshaDashboardScreen({
  token,
  onSignedOut,
  onOpenAlert,
}: {
  token: string;
  onSignedOut: () => void;
  onOpenAlert: (id: string) => void;
}) {
  const { t, lang } = useI18n();
  const [data, setData] = useState<AshaDashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'alerts' | 'follow' | 'code'>('alerts');
  const dataRef = useRef<AshaDashboard | null>(null);
  dataRef.current = data;
  const tRef = useRef(t);
  tRef.current = t;

  const load = useCallback(async () => {
    try {
      const d = await api.listAshaDashboard(token);
      setData(d);
      setError(null);
    } catch (err) {
      if (isUnauthorized(err)) {
        onSignedOut();
        return;
      }
      if (!dataRef.current) setError(tRef.current('asha.error'));
    }
  }, [token, onSignedOut]);

  useEffect(() => {
    void load();
    const id = window.setInterval(() => void load(), 2000);
    return () => window.clearInterval(id);
  }, [load]);

  if (!data) {
    return (
      <div className="screen asha-dash">
        <TopBar onBack={onSignedOut} right={<LangToggle />} />
        <div className="state-card">
          {error ? (
            <>
              <div className="state-icon amber">
                <Icon name="warning" size={34} />
              </div>
              <h1 className="h1">{t('asha.error')}</h1>
              <button type="button" className="btn btn-primary btn-lg" onClick={() => void load()}>
                <Icon name="refresh" size={20} />
                <span>{t('common.retry')}</span>
              </button>
            </>
          ) : (
            <>
              <span className="spinner" />
              <p className="sub">{t('asha.loading')}</p>
            </>
          )}
        </div>
      </div>
    );
  }

  const profile = data.profile;
  const name = pickName(profile, lang);
  const village = pickVillage(profile, lang);
  const openAlerts = data.alerts.filter((a) => !a.outcome);
  const historyAlerts = data.alerts.filter((a) => !!a.outcome);
  const pendingFollow = data.followups.filter((f) => f.status !== 'done');

  return (
    <div className="screen asha-dash">
      <header className="asha-top">
        <div className="asha-id">
          <span className="asha-avatar">
            <Icon name="user" size={24} />
          </span>
          <div className="asha-id-text">
            <strong>{t('asha.greeting', { name })}</strong>
            <small>{t('asha.village', { village, code: profile.code })}</small>
          </div>
        </div>
        <div className="asha-top-actions">
          <LangToggle />
          <button type="button" className="icon-btn" onClick={onSignedOut} aria-label={t('asha.signOut')} title={t('asha.signOut')}>
            <Icon name="logout" size={22} />
          </button>
        </div>
      </header>

      <div className="asha-notes">
        {apiMode === 'local' && <PracticeBadge label={t('asha.practiceNote')} />}
        <button type="button" className="chip chip--muted chip--btn" onClick={() => void load()}>
          <Icon name="refresh" size={13} />
          {t('asha.live')}
        </button>
      </div>

      <div className="tabs" role="tablist" aria-label={t('asha.title')}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'alerts'}
          className={`tab${tab === 'alerts' ? ' on' : ''}`}
          onClick={() => setTab('alerts')}
        >
          {t('asha.alertsTab')}
          {openAlerts.length > 0 && <span className="tab-badge">{openAlerts.length}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'follow'}
          className={`tab${tab === 'follow' ? ' on' : ''}`}
          onClick={() => setTab('follow')}
        >
          {t('asha.followTab')}
          {pendingFollow.length > 0 && <span className="tab-badge amber">{pendingFollow.length}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'code'}
          className={`tab${tab === 'code' ? ' on' : ''}`}
          onClick={() => setTab('code')}
        >
          {t('asha.codeTab')}
        </button>
      </div>

      {tab === 'alerts' && (
        <div className="tab-panel">
          <section>
            <h2 className="section-title">
              <span className="live-dot" aria-hidden="true" /> {t('asha.openTitle')}
            </h2>
            {openAlerts.length === 0 ? (
              <p className="empty-note">{t('asha.emptyOpen')}</p>
            ) : (
              <div className="alert-list">
                {openAlerts.map((a) => (
                  <AlertCard key={a.id} alert={a} onOpen={onOpenAlert} />
                ))}
              </div>
            )}
          </section>

          <section>
            <h2 className="section-title">{t('asha.historyTitle')}</h2>
            {historyAlerts.length === 0 ? (
              <p className="empty-note">{t('asha.emptyHistory')}</p>
            ) : (
              <div className="alert-list">
                {historyAlerts.map((a) => (
                  <AlertCard key={a.id} alert={a} onOpen={onOpenAlert} />
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'follow' && (
        <div className="tab-panel">
          <section>
            <h2 className="section-title">{t('asha.followTitle')}</h2>
            {data.followups.length === 0 ? (
              <p className="empty-note">{t('asha.emptyFollow')}</p>
            ) : (
              <div className="follow-list">
                {data.followups.map((f) => (
                  <FollowCard key={f.id} f={f} now={data.now} onOpen={f.alertId ? onOpenAlert : null} />
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'code' && (
        <div className="tab-panel">
          <ShareCard profile={profile} />
          <div className="detail-card contacts-card">
            <p>
              <Icon name="user" size={16} />
              <span>{name}</span>
            </p>
            <p>
              <Icon name="bell" size={16} />
              <span>{t('asha.anm', { name: pickAnmName({ anmName: profile.anmName, anmNameHi: profile.anmNameHi }, lang), phone: profile.anmPhone })}</span>
            </p>
            <p>
              <Icon name="pin" size={16} />
              <span>{pickPhcName({ phcName: profile.phcName, phcNameHi: profile.phcNameHi }, lang)}</span>
            </p>
          </div>
        </div>
      )}

      <Disclaimer />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Alert detail                                                         */
/* ------------------------------------------------------------------ */

export function AshaAlertScreen({
  token,
  alertId,
  onBack,
  onSignedOut,
}: {
  token: string;
  alertId: string;
  onBack: () => void;
  onSignedOut: () => void;
}) {
  const { t, lang } = useI18n();
  const [alert, setAlert] = useState<AlertRecord | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyAck, setBusyAck] = useState(false);
  const [busyOutcome, setBusyOutcome] = useState<Outcome | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const alertRef = useRef<AlertRecord | null>(null);
  alertRef.current = alert;
  const tRef = useRef(t);
  tRef.current = t;

  const load = useCallback(async () => {
    try {
      const d = await api.listAshaDashboard(token);
      const found = d.alerts.find((a) => a.id === alertId) ?? null;
      setAlert(found);
      setMissing(!found);
      setError(null);
    } catch (err) {
      if (isUnauthorized(err)) {
        onSignedOut();
        return;
      }
      if (!alertRef.current) setError(tRef.current('asha.error'));
    }
  }, [token, alertId, onSignedOut]);

  useEffect(() => {
    alertRef.current = null;
    setAlert(null);
    setMissing(false);
    setError(null);
    setActionError(null);
    void load();
    const id = window.setInterval(() => void load(), 1500);
    return () => window.clearInterval(id);
  }, [load]);

  const ack = async () => {
    if (busyAck) return;
    setBusyAck(true);
    setActionError(null);
    try {
      await api.ackAlert(token, alertId);
      await load();
    } catch (err) {
      if (isUnauthorized(err)) {
        onSignedOut();
        return;
      }
      setActionError(t('asha.ackError'));
    } finally {
      setBusyAck(false);
    }
  };

  const record = async (o: Outcome) => {
    if (busyOutcome) return;
    setBusyOutcome(o);
    setActionError(null);
    try {
      await api.recordOutcome(token, alertId, o);
      await load();
    } catch (err) {
      if (isUnauthorized(err)) {
        onSignedOut();
        return;
      }
      setActionError(t('link.error'));
    } finally {
      setBusyOutcome(null);
    }
  };

  if (!alert) {
    return (
      <div className="screen asha-detail">
        <TopBar title={t('asha.detailTitle')} onBack={onBack} right={<LangToggle />} />
        <div className="state-card">
          {missing ? (
            <>
              <div className="state-icon amber">
                <Icon name="warning" size={34} />
              </div>
              <h1 className="h1">{t('asha.notFound')}</h1>
              <button type="button" className="btn btn-primary btn-lg" onClick={onBack}>
                <Icon name="arrowLeft" size={20} />
                <span>{t('asha.back')}</span>
              </button>
            </>
          ) : error ? (
            <>
              <div className="state-icon amber">
                <Icon name="warning" size={34} />
              </div>
              <h1 className="h1">{t('asha.error')}</h1>
              <button type="button" className="btn btn-primary btn-lg" onClick={() => void load()}>
                <Icon name="refresh" size={20} />
                <span>{t('common.retry')}</span>
              </button>
            </>
          ) : (
            <>
              <span className="spinner" />
              <p className="sub">{t('asha.loading')}</p>
            </>
          )}
        </div>
      </div>
    );
  }

  const tone = statusTone(alert.status);
  const ashaName = pickName({ name: alert.ashaName, nameHi: alert.ashaNameHi }, lang);
  const anmName = pickAnmName({ anmName: alert.anmName, anmNameHi: alert.anmNameHi }, lang);
  const phcName = pickPhcName({ phcName: alert.phcName, phcNameHi: alert.phcNameHi }, lang);
  const reversed = [...alert.readings].reverse();
  const latestWave = reversed.find((r) => r.waveform && r.waveform.length > 1);
  const latestHeat = reversed.find((r) => r.heatmap && r.heatmap.length >= 192);
  const ackByRaw = alert.ackBy || '';
  const ackBy =
    !ackByRaw || ackByRaw === alert.ashaName
      ? ashaName
      : ackByRaw === alert.anmName
        ? anmName
        : ackByRaw;

  return (
    <div className="screen asha-detail">
      <TopBar title={t('asha.detailTitle')} onBack={onBack} right={<LangToggle />} />

      <section className={`detail-hero tone-${tone}`}>
        <span className="eyebrow">{t('alert.level', { age: t(`age.${alert.ageBand}`) })}</span>
        <div className="detail-hero-row">
          <span className={`status-chip big status-${alert.status}`}>{t(`asha.status.${alert.status}`)}</span>
          <small>{agoLabel(alert.createdAt, lang, t)}</small>
        </div>
        <h1 className="detail-counts">{countsText(alert.readings, t)}</h1>
        <p className="detail-signs">
          <Icon name={alert.dangerSigns.length ? 'warning' : 'shield'} size={16} />
          <span>
            {alert.dangerSigns.length
              ? t('asha.danger', { signs: signsText(alert.dangerSigns, t) })
              : t('asha.noDanger')}
          </span>
        </p>
        <p className="detail-family">{t('asha.family', { id: alert.familyId })}</p>

        {alert.parentPhone ? (
          <a className="btn btn-tonal btn-lg call-parent" href={`tel:+91${alert.parentPhone}`}>
            <Icon name="phone" size={22} />
            <span>{t('asha.callParent', { phone: alert.parentPhone })}</span>
          </a>
        ) : (
          <p className="detail-family">{t('asha.noParentPhone')}</p>
        )}

        {alert.status === 'notified_asha' && (
          <button type="button" className="btn btn-primary btn-lg ack-btn" disabled={busyAck} onClick={() => void ack()}>
            <Icon name="check" size={24} strokeWidth={2.6} />
            <span>{busyAck ? t('common.loading') : t('asha.ack')}</span>
          </button>
        )}

        {alert.ackAt && (
          <p className="acked-note">
            <Icon name="check" size={16} />
            <span>{t('asha.ackedBy', { name: ackBy, time: formatTime(alert.ackAt, lang) })}</span>
          </p>
        )}

        {alert.status === 'unanswered' && (
          <div className="error-box" role="alert">
            <Icon name="warning" size={18} />
            <span>{t('asha.unansweredNote')}</span>
          </div>
        )}
        {alert.status === 'escalated_anm' && (
          <div className="error-box warn" role="status">
            <Icon name="warning" size={18} />
            <span>{t('alert.escalated', { name: ashaName, anm: anmName })}</span>
          </div>
        )}
        {actionError && (
          <div className="error-box" role="alert">
            <Icon name="warning" size={18} />
            <span>{actionError}</span>
          </div>
        )}
      </section>

      <section className="detail-card">
        <h2 className="section-title">{t('asha.readings')}</h2>
        <ul className="reading-list">
          {alert.readings.map((r, i) => (
            <li key={r.id || i} className="reading-row">
              <span className={`reading-rate${r.rate === null ? ' muted' : ''}`}>
                {r.rate !== null && r.rate !== undefined ? r.rate : '—'}
              </span>
              <span className="reading-body">
                {r.rate !== null && r.rate !== undefined ? (
                  <strong>{t('common.bpm')}</strong>
                ) : (
                  <strong>{t('asha.noCount')}</strong>
                )}
                <small>
                  {formatTime(r.createdAt, lang)} •{' '}
                  {t(`result.source.${r.method === 'tap' ? 'tap' : r.method === 'none' ? 'danger' : 'camera'}`)}
                </small>
                {r.quality?.confidence !== undefined && (
                  <small>{t('asha.quality', { q: t(qualityLabelKey(r.quality.confidence)) })}</small>
                )}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {latestWave && (
        <section className="detail-card">
          <h2 className="section-title">
            <Icon name="wave" size={16} />
            {t('asha.waveformTitle')}
          </h2>
          <Waveform data={latestWave.waveform!} height={92} color={levelColor(alert.level)} />
        </section>
      )}
      {!latestWave && <p className="empty-note">{t('asha.noWaveform')}</p>}

      {latestHeat && (
        <section className="detail-card">
          <h2 className="section-title">
            <Icon name="pin" size={16} />
            {t('asha.heatTitle')}
          </h2>
          <HeatOverlay heatmap={latestHeat.heatmap!} className="heat-result" />
        </section>
      )}

      <section className="detail-card outcome-card">
        <h2 className="section-title">{t('asha.outcomeTitle')}</h2>
        <p className="sub">{t('asha.outcomeHint')}</p>
        <div className="outcome-grid">
          {OUTCOMES.map((o) => {
            const on = alert.outcome === o;
            return (
              <button
                key={o}
                type="button"
                className={`outcome-btn${on ? ' on' : ''}`}
                disabled={busyOutcome !== null}
                onClick={() => void record(o)}
              >
                <Icon name={on ? 'check' : 'arrowRight'} size={16} />
                <span>{busyOutcome === o ? t('common.loading') : t(`outcome.${o}`)}</span>
              </button>
            );
          })}
        </div>
        {alert.outcome && (
          <p className="outcome-recorded">
            <Icon name="check" size={16} />
            <span>{t('asha.outcomeRecorded', { outcome: t(`outcome.${alert.outcome}`) })}</span>
          </p>
        )}
      </section>

      <section className="detail-card contacts-card">
        <p>
          <Icon name="user" size={16} />
          <span>{ashaName}</span>
        </p>
        <p>
          <Icon name="bell" size={16} />
          <span>{t('asha.anm', { name: anmName, phone: alert.anmPhone })}</span>
        </p>
        <p>
          <Icon name="pin" size={16} />
          <span>{phcName}</span>
        </p>
      </section>

      <div className="stack">
        <button type="button" className="btn btn-ghost btn-lg" onClick={onBack}>
          <Icon name="arrowLeft" size={20} />
          <span>{t('asha.back')}</span>
        </button>
      </div>

      <Disclaimer />
    </div>
  );
}
