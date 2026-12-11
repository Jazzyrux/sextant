import * as React from 'react';
import { t } from '../../../../i18n/index.js';
import { useBhoteKoshiPanelStore } from '../../../../ui/stores/bhoteKoshiPanel.js';
import { applicationPinia } from '../../../../ui/vueRuntime.js';
import { useMagasin } from '../../../lib/pont.ts';
import { CurseurUi } from '../../../molecules/curseur-ui.tsx';

type Any = Record<string, any>;

/**
 * The Bhote Koshi reconstruction controls, at the end of the context rail, as
 * the event layer presents them. Clicks and slider moves go back to the layer.
 *
 * The layer presents each control's words, hidden, disabled and value in
 * `panel.refs`, so the markup reads them instead of owning them.
 */
export function PanneauBhoteKoshi({ pinia }: { pinia?: unknown }) {
  const magasin = (pinia ??
    applicationPinia()) as ReturnType<typeof applicationPinia>;
  const store = useMagasin(useBhoteKoshiPanelStore(magasin));
  const panel = store.panel as Any | null;
  const controls = store.controls as Any | null;
  if (!panel) return null;
  const call = (name: string, ...args: Any[]) =>
    (controls as Any | null)?.[name]?.(...args);
  const refs = panel.refs as Record<string, Any>;
  const before = panel.beforeDate as Any;
  const after = panel.afterDate as Any;
  const date = (entry: Any) => (
    <>
      {entry.date ? `${entry.name} · ` : entry.name}
      {entry.date ? <span className="bhote-event-date">{entry.date}</span> : null}
    </>
  );

  return (
    <aside
      id="bhote-koshi-event-panel"
      className={panel.sceneBeat ? 'bhote-event-scene-beat' : undefined}
      aria-label={t('Bhote Koshi flood reconstruction controls')}
    >
      <div className="bhote-event-header">
        <div>
          <div className="bhote-event-kicker">
            {t('EVENT RECONSTRUCTION · 26 AUG 2026')}
          </div>
          <div className="bhote-event-title">
            {t('BHOTE KOSHI OUTBURST FLOOD')}
          </div>
        </div>
        <button
          className="bhote-event-icon-btn"
          type="button"
          data-action="close"
          title={t('Close event layer')}
          aria-label={t('Close event layer')}
          onClick={() => call('close')}
        >
          ×
        </button>
      </div>
      <div className="bhote-event-status-row">
        <span
          className="bhote-event-status observed"
          hidden={refs.observedStatus.hidden || undefined}
        >
          {t('OBSERVED IMAGERY')}
        </span>
        <span className="bhote-event-status reconstructed">
          {t('SCHEMATIC CORRIDOR')}
        </span>
      </div>
      <section
        className="bhote-event-section"
        data-role="imagery-comparison"
        hidden={refs.imagerySection.hidden || undefined}
      >
        <div className="bhote-event-section-head">
          <span>{t('2021 HISTORICAL REFERENCE / 2026 POST-EVENT')}</span>
          <span data-role="split-readout">{refs.splitReadout.textContent}</span>
        </div>
        <CurseurUi
          className="bhote-event-range"
          unstyled
          data-role="split"
          min={0}
          max={100}
          value={refs.splitInput.value}
          aria-label={t('Historical reference and post-event image split')}
          onValue={(value) => call('setSplit', value / 100)}
        />
        <div className="bhote-event-dates">
          <span data-role="before-date">{date(before)}</span>
          <span data-role="after-date">{date(after)}</span>
        </div>
      </section>
      <section className="bhote-event-section">
        <div className="bhote-event-section-head">
          <span data-role="timeline-label">{refs.timelineLabel.textContent}</span>
          <span data-role="time">{refs.time.textContent}</span>
        </div>
        <CurseurUi
          className="bhote-event-range flood"
          unstyled
          data-role="progress"
          min={0}
          max={1000}
          value={refs.progressInput.value}
          hidden={refs.progressInput.hidden || undefined}
          disabled={refs.progressInput.disabled}
          aria-label={refs.progressInput.attributes['aria-label']}
          onValue={(value) => call('previewProgress', value / 1000)}
          onNativeChange={(event) =>
            call('commitProgress', Number((event.target as HTMLInputElement).value) / 1000, {
              final: true,
            })
          }
        />
        <div
          className="bhote-event-story-nav"
          aria-label={t('Story beat navigation')}
        >
          <button
            type="button"
            data-action="previous-beat"
            title={t('Previous story beat')}
            aria-label={refs.previousButton.attributes['aria-label']}
            disabled={refs.previousButton.disabled}
            onClick={() => call('previousBeat')}
          >
            ‹
          </button>
          <div className="bhote-event-story-current">
            <span data-role="beat-index">{refs.beatIndex.textContent}</span>
            <strong data-role="beat-title" aria-live="polite">
              {refs.beatTitle.textContent}
            </strong>
            <small data-role="beat-meta">{refs.beatMeta.textContent}</small>
          </div>
          <button
            type="button"
            data-action="next-beat"
            title={t('Next story beat')}
            aria-label={refs.nextButton.attributes['aria-label']}
            disabled={refs.nextButton.disabled}
            onClick={() => call('nextBeat')}
          >
            ›
          </button>
        </div>
        <div className="bhote-event-actions">
          <button
            type="button"
            data-action="play"
            aria-label={refs.playButton.attributes['aria-label']}
            disabled={refs.playButton.disabled}
            onClick={() => call('play')}
          >
            {refs.playButton.textContent}
          </button>
          <button
            type="button"
            data-action="play-scene"
            hidden={refs.playSceneButton.hidden || undefined}
            title={t('Play the next shot and continue through this scene')}
            aria-label={refs.playSceneButton.attributes['aria-label']}
            disabled={refs.playSceneButton.disabled}
            onClick={() => call('playScene')}
          >
            {refs.playSceneButton.textContent}
          </button>
          <button
            type="button"
            data-action="cinematic"
            aria-pressed={refs.cinematicButton.attributes['aria-pressed']}
            hidden={refs.cinematicButton.hidden || undefined}
            disabled={refs.cinematicButton.disabled}
            onClick={() => call('toggleCinematic')}
          >
            {refs.cinematicButton.textContent}
          </button>
          <button
            type="button"
            data-action="story-replay"
            aria-label={refs.storyReplayButton.attributes['aria-label']}
            hidden={refs.storyReplayButton.hidden || undefined}
            disabled={refs.storyReplayButton.disabled}
            onClick={() => call('replayCinematic')}
          >
            {refs.storyReplayButton.textContent}
          </button>
          <button
            type="button"
            data-action="open-source"
            hidden={refs.openSourceButton.hidden || undefined}
            disabled={refs.openSourceButton.disabled}
            onClick={() => call('openActiveSource')}
          >
            {t('↗ OPEN ORIGINAL')}
          </button>
          <button
            type="button"
            data-action="corridor"
            hidden={refs.corridorButton.hidden || undefined}
            disabled={refs.corridorButton.disabled}
            onClick={() => call('focusCorridor')}
          >
            {t('⌖ LOWER GORGE')}
          </button>
        </div>
      </section>
      <details className="bhote-event-evidence">
        <summary>
          {t('FIELD REPORTS · {count}', { count: panel.reports.length })}
        </summary>
        <div className="bhote-event-report-list">
          {(panel.reports as Any[]).map((report, index) => (
            <button
              key={index}
              type="button"
              className="bhote-event-report"
              onClick={() => call('openReport', index)}
            >
              <span>{report.label}</span>
              <small>{report.status}</small>
            </button>
          ))}
        </div>
      </details>
      <div className="bhote-event-credit">
        <span>
          {t('GEOLOCATIONS · {credit}', { credit: 'GEO GEORGE SHADRACH' })}
        </span>
        <button
          type="button"
          data-action="geolocation-map"
          onClick={() => call('openGeolocationMap')}
        >
          {t('↗ OPEN PUBLIC MAP')}
        </button>
      </div>
      <p className="bhote-event-caveat">
        <span data-role="caveat">{refs.caveat.textContent}</span>
        <span
          data-role="imagery-cloud-note"
          hidden={refs.imageryCloudNote.hidden || undefined}
        >
          {t(' Clouds are preserved from the source imagery.')}
        </span>
      </p>
    </aside>
  );
}
