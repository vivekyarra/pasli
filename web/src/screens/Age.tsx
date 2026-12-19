import type { ReactElement } from 'react';
import { useI18n } from '../i18n';
import { TopBar } from '../components/Chrome';
import { AgeInfant, AgeNewborn, AgeToddler, Icon } from '../components/Illustrations';
import { AGE_BANDS, type AgeBand } from '../decision/rules';

const ART: Record<AgeBand, (p: { size?: number }) => ReactElement> = {
  under2m: AgeNewborn,
  m2to11: AgeInfant,
  m12to59: AgeToddler,
};

export function AgeScreen({ onPick, onBack }: { onPick: (band: AgeBand) => void; onBack: () => void }) {
  const { t } = useI18n();
  return (
    <div className="screen">
      <TopBar onBack={onBack} />
      <div className="screen-head">
        <h1 className="h1">{t('age.title')}</h1>
        <p className="sub">{t('age.subtitle')}</p>
      </div>
      <div className="age-list">
        {AGE_BANDS.map((b) => {
          const Art = ART[b.id];
          return (
            <button key={b.id} type="button" className="age-card" onClick={() => onPick(b.id)}>
              <div className="age-art">
                <Art size={92} />
              </div>
              <div className="age-text">
                <strong>{t(`age.${b.id}`)}</strong>
                <span className="age-hint">{t(`age.${b.id}.hint`)}</span>
                <span className="chip chip--coral">
                  <Icon name="wave" size={13} />
                  {t('age.fastAt', { rate: b.cutoffBpm })}
                </span>
              </div>
              <span className="age-arrow">
                <Icon name="arrowRight" size={22} />
              </span>
            </button>
          );
        })}
      </div>
      <p className="footnote">{t('result.cutoffs')}</p>
    </div>
  );
}
