import { t } from '../../../i18n/index.js';

/** The corner title: logo, wordmark, subtitle, and the FPS readout when a
 * monitor counts frames. */
export function BarreTitre({
  fps,
}: {
  fps: { visible: boolean; text: string } | null;
}) {
  return (
    <div id="title-bar" className="gev-title-bar">
      <div className="title-glow" />
      <h1>
        <span
          className="title-logo brand-logo"
          data-logo-gaze=""
          data-logo-src="/logo.svg"
          aria-hidden="true"
        >
          <img src="/logo.svg" alt="" />
        </span>{' '}
        <span translate="no">SEXTANT</span>
      </h1>
      <p className="subtitle scene-text-holdout">
        {t('NO PLACE LEFT BEHIND')}
      </p>
      {fps ? (
        <div
          className="frame-rate-readout scene-text-holdout"
          hidden={!fps.visible}
          title={t('Rendered globe frames per second · toggle with `')}
        >
          {fps.text}
        </div>
      ) : null}
    </div>
  );
}
