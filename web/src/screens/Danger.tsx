import type { ReactElement } from 'react';
import { useI18n } from '../i18n';
import { TopBar } from '../components/Chrome';
import {
  DangerCannotDrink,
  DangerChestIndrawing,
  DangerConvulsion,
  DangerGruntingBlue,
  DangerSleepy,
  Icon,
} from '../components/Illustrations';
import { DANGER_SIGNS, type DangerSign } from '../decision/rules';

const ART: Record<DangerSign, (p: { size?: number }) => ReactElement> = {
  cannot_drink: DangerCannotDrink,
  convulsion: DangerConvulsion,
  very_sleepy: DangerSleepy,
  chest_indrawing: DangerChestIndrawing,
  grunting_blue: DangerGruntingBlue,
};

export function DangerScreen({
  index,
  onAnswer,
  onBack,
}: {
  index: number;
  onAnswer: (sign: DangerSign, yes: boolean) => void;
  onBack: () => void;
}) {
  const { t } = useI18n();
  const sign = DANGER_SIGNS[Math.min(index, DANGER_SIGNS.length - 1)];
  const Art = ART[sign];
  const n = DANGER_SIGNS.length;

  return (
    <div className="screen danger-screen">
      <TopBar onBack={onBack} />
      <div className="danger-progress">
        <div className="danger-dots" aria-hidden="true">
          {DANGER_SIGNS.map((s, i) => (
            <span key={s} className={`dot${i === index ? ' on' : ''}${i < index ? ' done' : ''}`} />
          ))}
        </div>
        <span className="danger-count">{t('danger.progress', { i: index + 1, n })}</span>
      </div>

      <div className="danger-card" key={sign}>
        <div className="danger-art">
          <Art size={168} />
        </div>
        <h1 className="danger-q">{t(`danger.${sign}.q`)}</h1>
        <p className="danger-hint">{t(`danger.${sign}.hint`)}</p>
      </div>

      <div className="danger-actions">
        <button type="button" className="btn btn-yes" onClick={() => onAnswer(sign, true)}>
          <Icon name="check" size={26} />
          <span>{t('common.yes')}</span>
        </button>
        <button type="button" className="btn btn-no" onClick={() => onAnswer(sign, false)}>
          <span>{t('common.no')}</span>
        </button>
      </div>
      <p className="danger-foot">
        <Icon name="warning" size={15} /> {t('danger.anyYes')}
      </p>
    </div>
  );
}
