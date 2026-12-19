import { useState, type FormEvent } from 'react';
import { useI18n } from '../i18n';
import { api, apiMode } from '../api/client';
import { ApiError, type AshaProfile } from '../api/types';
import { LogoMark, Icon } from '../components/Illustrations';
import { TopBar, LangToggle, PracticeBadge, Disclaimer } from '../components/Chrome';
import { saveAshaAuth } from '../state';

export function AshaLoginScreen({
  onBack,
  onLoggedIn,
}: {
  onBack: () => void;
  onLoggedIn: (auth: { token: string; profile: AshaProfile }) => void;
}) {
  const { t } = useI18n();
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.login(phone, password);
      saveAshaAuth({ token: res.token, profileJson: JSON.stringify(res.profile) });
      onLoggedIn(res);
    } catch (err) {
      setError(err instanceof ApiError && (err.status === 401 || err.code === 'invalid_credentials') ? t('ashaLogin.error') : t('link.error'));
    } finally {
      setBusy(false);
    }
  };

  const fillPractice = () => {
    setPhone('9876543210');
    setPassword('pasli123');
    setError(null);
  };

  return (
    <div className="screen asha-login">
      <TopBar onBack={onBack} right={<LangToggle />} />
      <div className="login-hero">
        <LogoMark size={58} />
        <h1 className="h1">{t('ashaLogin.title')}</h1>
        <p className="sub">{t('ashaLogin.note')}</p>
      </div>

      <form className="login-form stack" onSubmit={(e) => void submit(e)}>
        <label className="field">
          <span className="field-label">{t('ashaLogin.phone')}</span>
          <input
            className="text-input"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value);
              setError(null);
            }}
            placeholder="98765 43210"
          />
        </label>
        <label className="field">
          <span className="field-label">{t('ashaLogin.password')}</span>
          <input
            className="text-input"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setError(null);
            }}
            placeholder="••••••••"
          />
        </label>

        {error && (
          <div className="error-box" role="alert">
            <Icon name="warning" size={18} />
            <span>{error}</span>
          </div>
        )}

        <button type="submit" className="btn btn-primary btn-lg" disabled={busy || !phone.trim() || !password}>
          <Icon name="user" size={22} />
          <span>{busy ? t('ashaLogin.working') : t('ashaLogin.submit')}</span>
        </button>
      </form>

      {apiMode === 'local' && (
        <div className="practice-panel">
          <div className="practice-panel-head">
            <PracticeBadge label={t('common.practice')} />
          </div>
          <p className="practice-panel-hint">{t('ashaLogin.practiceHint')}</p>
          <div className="practice-buttons">
            <button type="button" className="btn btn-tonal btn-sm" onClick={fillPractice}>
              <Icon name="user" size={16} />
              {t('ashaLogin.fillPractice')}
            </button>
          </div>
        </div>
      )}

      <Disclaimer />
    </div>
  );
}
