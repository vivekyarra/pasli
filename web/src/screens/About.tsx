import { useI18n } from '../i18n';
import { TopBar, LangToggle, Disclaimer } from '../components/Chrome';
import { Icon } from '../components/Illustrations';

export function AboutScreen({ onBack }: { onBack: () => void }) {
  const { t } = useI18n();
  return (
    <div className="screen about-screen">
      <TopBar title={t('about.title')} onBack={onBack} right={<LangToggle />} />
      <div className="about-card">
        <div className="about-p">
          <Icon name="wave" size={20} />
          <p>{t('about.p1')}</p>
        </div>
        <div className="about-p">
          <Icon name="clock" size={20} />
          <p>{t('about.p2')}</p>
        </div>
        <div className="about-p">
          <Icon name="shield" size={20} />
          <p>{t('about.privacy')}</p>
        </div>
        <div className="about-p">
          <Icon name="check" size={20} />
          <p>{t('about.ai')}</p>
        </div>
      </div>
      <div className="about-section">
        <h2>{t('about.limitsTitle')}</h2>
        <p>{t('about.limits')}</p>
      </div>
      <div className="about-section">
        <h2>{t('about.priorTitle')}</h2>
        <p>{t('about.prior')}</p>
      </div>
      <div className="about-section">
        <h2>{t('about.voiceTitle')}</h2>
        <p>{t('about.voice')}</p>
      </div>
      <div className="about-section about-credits">
        <p>{t('about.credits')}</p>
        <p className="muted">{t('about.openSource')}</p>
      </div>
      <a className="link-btn" href="#/validate">
        {t('about.validate')}
      </a>
      <Disclaimer />
    </div>
  );
}
