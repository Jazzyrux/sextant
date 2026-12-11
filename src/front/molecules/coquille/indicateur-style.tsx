import { t } from '../../../i18n/index.js';

/** The active visual style, top right. Hidden on a phone by the stylesheet. */
export function IndicateurStyle({
  style,
}: {
  style: { label: string } | null;
}) {
  return (
    <div id="style-indicator">
      <span className="indicator-label scene-text-holdout">
        {t('ACTIVE STYLE')}
      </span>
      <span
        className="indicator-value scene-text-holdout"
        id="active-style-name"
      >
        {style ? style.label : t('NORMAL')}
      </span>
    </div>
  );
}
