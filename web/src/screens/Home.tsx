import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { Icon, LogoMark } from '../components/Illustrations';
import { LangToggle } from '../components/Chrome';
import { FairyLights, SnowCap, Snowflake, WinterScene } from '../components/Winter';
import { Waveform } from '../components/Waveform';
import { pickName, pickVillage } from '../api/names';
import { apiMode } from '../api/client';
import type { Session } from '../state';
import { clearHistory, historyShareText, loadHistory, type HistoryEntry } from '../history';

const HERO_WAVE = [
  0, 0.4, 0.9, 0.6, -0.2, -0.8, -1, -0.4, 0.5, 1, 0.7, 0, -0.7, -0.9, -0.3, 0.6, 1, 0.5, -0.1, -0.8, -0.9, -0.4,
  0.3, 0.9, 0.8, 0.1, -0.6, -0.9, -0.5, 0.2, 0.8, 0.9, 0.4, -0.3, -0.8, -0.7, 0, 0.6, 0.8, 0.4, -0.1, -0.3,
];

export function HomeScreen({
  session,
  pendingCount,
  onCount,
  onLink,
  onAbout,
  onAlertStatus,
}: {
  session: Session;
  pendingCount: number;
  onCount: () => void;
  onLink: () => void;
  onAbout: () => void;
  onAlertStatus: (alertId: string) => void;
}) {
  const { t, lang } = useI18n();
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory());
  const [shared, setShared] = useState(false);

  const shareHistory = async () => {
    const text = historyShareText(history, t, lang === 'hi' ? 'hi-IN' : 'en-IN');
    try {
      if (navigator.share) {
        await navigator.share({ text });
        return;
      }
    } catch {
      return; // the share sheet was closed
    }
    try {
      await navigator.clipboard.writeText(text);
      setShared(true);
      window.setTimeout(() => setShared(false), 2200);
    } catch {
      window.location.href = `https://wa.me/?text=${encodeURIComponent(text)}`;
    }
  };

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);

  const link = session.link;
  const linkedName = link ? pickName({ name: link.ashaName, nameHi: link.ashaNameHi }, lang) : '';
  const linkedVillage = link ? pickVillage({ village: link.village, villageHi: link.villageHi }, lang) : '';
  const activeAlert = session.lastAlert && Date.now() - session.lastAlert.createdAt < 24 * 60 * 60 * 1000 ? session.lastAlert : null;

  return (
    <div className="screen home">
      <header className="home-top">
        <div className="brand">
          <LogoMark size={44} />
          <div>
            <div className="brand-name">{t('app.name')}</div>
            <div className="brand-sub">{t('app.tagline')}</div>
          </div>
        </div>
        <LangToggle />
      </header>

      <FairyLights />

      <section className="home-hero">
        <SnowCap />
        <div className="hero-glow" aria-hidden="true" />
        <div className="hero-wave" aria-hidden="true">
          <Waveform data={HERO_WAVE} height={66} color="#9bdcff" live />
        </div>
        <button type="button" className="btn btn-primary btn-hero" onClick={onCount}>
          <span className="hero-pulse" aria-hidden="true" />
          <Icon name="wave" size={30} />
          <span>{t('home.cta')}</span>
          <Icon name="arrowRight" size={24} />
        </button>
        <p className="hero-note">
          <Icon name="shield" size={15} /> {t('setup.videoHint')}
        </p>
      </section>

      <div className="home-stack">
        {activeAlert && (
          <button type="button" className="row-card row-card--alert" onClick={() => onAlertStatus(activeAlert.id)}>
            <span className="row-icon red">
              <Icon name="bell" size={22} />
            </span>
            <span className="row-text">
              <strong>{t('result.alertSent')}</strong>
            </span>
            <Icon name="arrowRight" size={20} />
          </button>
        )}

        <button type="button" className={`row-card${link ? ' row-card--linked' : ''}`} onClick={onLink}>
          <span className={`row-icon${link ? ' green' : ' coral'}`}>
            <Icon name={link ? 'check' : 'user'} size={22} />
          </span>
          <span className="row-text">
            <strong>{link ? t('link.linkedTitle') : t('home.linkAsha')}</strong>
            <small>{link ? t('home.linkedTo', { name: linkedName, village: linkedVillage }) : t('home.noAsha')}</small>
          </span>
          <Icon name="arrowRight" size={20} />
        </button>

        {pendingCount > 0 && (
          <div className="row-card row-card--static">
            <span className="row-icon amber">
              <Icon name="clock" size={22} />
            </span>
            <span className="row-text">
              <strong>{t('home.pending', { n: pendingCount })}</strong>
            </span>
          </div>
        )}

        {history.length > 0 && (
          <section className="history-card" aria-label={t('history.title')}>
            <div className="history-head">
              <strong>{t('history.title')}</strong>
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  clearHistory();
                  setHistory([]);
                }}
              >
                {t('history.clear')}
              </button>
            </div>
            <ul className="history-list">
              {history.slice(0, 4).map((e) => (
                <li key={e.id} className={`history-row level-${e.level}`}>
                  <span className="history-dot" aria-hidden="true" />
                  <span className="history-rate">
                    {e.rate === null ? t('history.dangerSign') : t('history.perMin', { rate: e.rate })}
                  </span>
                  <span className="history-level">{t(`history.level.${e.level}`)}</span>
                  <time className="history-time">
                    {new Date(e.at).toLocaleTimeString(lang === 'hi' ? 'hi-IN' : 'en-IN', { hour: '2-digit', minute: '2-digit' })}
                    {e.demo ? ` · ${t('common.demo')}` : ''}
                  </time>
                </li>
              ))}
            </ul>
            <button type="button" className="btn btn-tonal btn-sm history-share" onClick={() => void shareHistory()}>
              <Icon name={shared ? 'check' : 'arrowRight'} size={18} />
              <span>{shared ? t('history.copied') : t('history.share')}</span>
            </button>
          </section>
        )}

        <div className="home-chips">
          <span className={`chip ${online ? 'chip--teal' : 'chip--amber'}`}>
            <Icon name={online ? 'shield' : 'clock'} size={14} />
            {online ? t('home.offlineReady') : t('common.offline')}
          </span>
          {apiMode === 'demo' && (
            <button type="button" className="chip chip--muted" onClick={() => (window.location.hash = '#/asha/login')}>
              {t('common.demo')}
            </button>
          )}
        </div>

        <button type="button" className="row-card row-card--asha" onClick={() => (window.location.hash = '#/asha/login')}>
          <span className="row-icon blue">
            <Icon name="bell" size={22} />
          </span>
          <span className="row-text">
            <strong>{t('home.ashaLogin')}</strong>
          </span>
          <Icon name="arrowRight" size={20} />
        </button>

        <button type="button" className="link-btn" onClick={onAbout}>
          {t('home.about')}
        </button>
      </div>

      <div className="winter-block">
        <p className="winter-greeting">
          <Snowflake size={15} />
          <span>{t('home.greeting')}</span>
          <Snowflake size={15} />
        </p>
        <WinterScene />
      </div>

      <footer className="home-footer">
        <Icon name="shield" size={15} />
        <span>{t('app.disclaimer')}</span>
      </footer>
    </div>
  );
}
