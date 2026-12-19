import { useState } from 'react';
import { useI18n } from '../i18n';
import { TopBar, LangToggle, Disclaimer } from '../components/Chrome';
import { Icon } from '../components/Illustrations';
import { api } from '../api/client';
import { ApiError, type LinkInfo } from '../api/types';
import { pickName, pickVillage } from '../api/names';
import { cleanPhone, type Contacts, type Session } from '../state';

export function LinkScreen({
  session,
  initialCode,
  onLinked,
  onUnlinked,
  onContinue,
  onContacts,
  onBack,
}: {
  session: Session;
  initialCode?: string;
  onLinked: (link: LinkInfo) => void;
  onUnlinked: () => void;
  onContinue: () => void;
  onContacts: (contacts: Contacts) => void;
  onBack: () => void;
}) {
  const { t, lang } = useI18n();
  const [code, setCode] = useState((initialCode || '').trim().toUpperCase().slice(0, 6));
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const link = session.link;
  const contacts = session.contacts;
  const contactsCard = (
    <section className="contacts-card">
      <strong>{t('link.contactsTitle')}</strong>
      <label className="field">
        <span className="field-label">{t('link.contactAsha')}</span>
        <input
          className="text-input"
          type="tel"
          inputMode="numeric"
          autoComplete="off"
          placeholder="98765 43210"
          value={contacts.asha}
          onChange={(e) => onContacts({ ...contacts, asha: cleanPhone(e.target.value) })}
        />
      </label>
      <label className="field">
        <span className="field-label">{t('link.contactAnm')}</span>
        <input
          className="text-input"
          type="tel"
          inputMode="numeric"
          autoComplete="off"
          placeholder="98765 43210"
          value={contacts.anm}
          onChange={(e) => onContacts({ ...contacts, anm: cleanPhone(e.target.value) })}
        />
      </label>
      <p className="contacts-hint">
        <Icon name="shield" size={14} /> {t('link.contactsHint')}
      </p>
    </section>
  );

  const submit = async () => {
    const clean = code.trim().toUpperCase();
    if (clean.length < 4 || busy) return;
    setBusy(true);
    setError(null);
    try {
      const info = await api.link(clean, session.familyId, agreed);
      onLinked(info);
    } catch (err) {
      if (err instanceof ApiError && (err.code === 'code_not_found' || err.status === 404)) setError(t('link.invalid'));
      else setError(t('link.error'));
    } finally {
      setBusy(false);
    }
  };

  if (link) {
    const name = pickName({ name: link.ashaName, nameHi: link.ashaNameHi }, lang);
    const village = pickVillage({ village: link.village, villageHi: link.villageHi }, lang);
    return (
      <div className="screen">
        <TopBar title={t('link.title')} onBack={onBack} right={<LangToggle />} />
        <div className="linked-card">
          <div className="linked-check">
            <Icon name="check" size={42} strokeWidth={2.6} />
          </div>
          <h1 className="h1">{t('link.linkedTitle')}</h1>
          <p className="linked-name">{name}</p>
          <p className="sub">{village}</p>
          <div className="code-chip" aria-label={t('link.code')}>
            <Icon name="user" size={16} />
            <span>{link.code}</span>
          </div>
        </div>
        <div className="stack">
          <button type="button" className="btn btn-primary btn-lg" onClick={onContinue}>
            {t('link.continue')}
            <Icon name="arrowRight" size={22} />
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              onUnlinked();
              setCode('');
              setAgreed(false);
            }}
          >
            {t('link.unlink')}
          </button>
        </div>
        {contactsCard}
        <Disclaimer />
      </div>
    );
  }

  return (
    <div className="screen">
      <TopBar title={t('link.title')} onBack={onBack} right={<LangToggle />} />
      <div className="screen-head">
        <div className="link-art">
          <Icon name="user" size={34} />
        </div>
        <h1 className="h1">{t('link.title')}</h1>
        <p className="sub">{t('link.hint')}</p>
      </div>

      <label className="field">
        <span className="field-label">{t('link.placeholder')}</span>
        <input
          className="code-input"
          value={code}
          onChange={(e) => {
            setCode(e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 6));
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void submit();
          }}
          placeholder="NURSE1"
          autoCapitalize="characters"
          autoComplete="off"
          inputMode="text"
          maxLength={6}
          aria-label={t('link.placeholder')}
        />
      </label>

      <label className="consent-row">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        <span>
          <strong>{t('link.consentAgree')}</strong>
          <small>{t('link.consent')}</small>
        </span>
      </label>

      {error && (
        <div className="error-box" role="alert">
          <Icon name="warning" size={18} />
          <span>{error}</span>
        </div>
      )}

      <div className="stack">
        <button type="button" className="btn btn-primary btn-lg" disabled={!agreed || code.trim().length < 4 || busy} onClick={() => void submit()}>
          {busy ? t('common.loading') : t('link.submit')}
          {!busy && <Icon name="arrowRight" size={22} />}
        </button>
      </div>
      {contactsCard}
      <Disclaimer />
    </div>
  );
}
