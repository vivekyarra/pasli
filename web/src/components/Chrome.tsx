import type { ReactNode } from 'react';
import { useI18n } from '../i18n';
import { Icon } from './Illustrations';

export function TopBar({ title, onBack, right }: { title?: string; onBack?: () => void; right?: ReactNode }) {
  return (
    <header className="topbar">
      {onBack ? (
        <button type="button" className="icon-btn" onClick={onBack} aria-label="Back">
          <Icon name="arrowLeft" size={26} />
        </button>
      ) : (
        <span className="icon-btn ghost" />
      )}
      {title ? <h1 className="topbar-title">{title}</h1> : <div className="topbar-title-spacer" />}
      <div className="topbar-right">{right}</div>
    </header>
  );
}

export function LangToggle() {
  const { lang, setLang } = useI18n();
  return (
    <div className="lang-toggle" role="group" aria-label="Language">
      <button type="button" className={lang === 'hi' ? 'on' : ''} onClick={() => setLang('hi')} aria-pressed={lang === 'hi'}>
        हिं
      </button>
      <button type="button" className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')} aria-pressed={lang === 'en'}>
        EN
      </button>
    </div>
  );
}

export function PracticeBadge({ label, tone = 'amber' }: { label: string; tone?: 'amber' | 'blue' }) {
  return (
    <div className={`practice-badge ${tone}`}>
      <Icon name="wave" size={16} />
      <span>{label}</span>
    </div>
  );
}

export function Disclaimer({ text }: { text?: string }) {
  const { t } = useI18n();
  return (
    <p className="disclaimer">
      <Icon name="shield" size={15} />
      <span>{text ?? t('app.disclaimer')}</span>
    </p>
  );
}

export function PlayButton({ onClick, label, big = false }: { onClick: () => void; label: string; big?: boolean }) {
  return (
    <button type="button" className={`btn btn-ghost voice-btn${big ? ' big' : ''}`} onClick={onClick}>
      <Icon name="volume" size={20} />
      <span>{label}</span>
    </button>
  );
}

export function Chevron() {
  return <Icon name="arrowRight" size={22} />;
}
