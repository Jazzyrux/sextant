import * as React from 'react';
import { t } from '../../../../i18n/index.js';
import {
  cameraSourceMap,
  cctvCameraSources,
  cctvCameraStatusSummary,
  filterCctvOptions,
  readCctvCameras,
} from '../../../../ui/cctv/cameraFilter.js';
import { useCctvStore } from '../../../../ui/stores/cctv.js';
import { applicationPinia } from '../../../../ui/vueRuntime.js';
import { useMagasin } from '../../../lib/pont.ts';
import { PHRASE_IMAGES_SANS_SERVEUR, serveurAbsent } from '../../../lib/releve.ts';
import { BoutonUi } from '../../../molecules/bouton-ui.tsx';

type Any = Record<string, any>;

const optionsOf = (picker: Any | null) => (picker?.options || []) as Any[];
const recordsOf = (picker: Any | null) =>
  picker ? (readCctvCameras((globalThis as Any).window) as Any[]) : [];
const sourcesOf = (records: Any[]) => cameraSourceMap(records);
const sourceOptions = (picker: Any | null, records: Any[]) =>
  cctvCameraSources(optionsOf(picker), sourcesOf(records));
const activeValue = (picker: Any | null) => {
  const selection = picker?.selection;
  return selection && 'value' in selection ? String(selection.value) : '';
};
const activeLabel = (picker: Any | null) =>
  optionsOf(picker).find((option) => String(option.value) === activeValue(picker))
    ?.label || '';
const visibleCameras = (
  picker: Any | null,
  records: Any[],
  query: string,
  source: string,
) =>
  filterCctvOptions(optionsOf(picker), {
    query,
    source,
    sources: sourcesOf(records),
    keepValue: activeValue(picker),
  }) as Any[];
const health = (records: Any[]) => cctvCameraStatusSummary(records);

/**
 * One click-to-type pose chip. The panel's delegated click starts an edit in
 * CctvControls; the chip then holds a number input that ends the edit on
 * Enter, blur or Escape.
 */
function ValeurCal({
  field,
  label,
  magasin,
}: {
  field: string;
  label: string;
  magasin: ReturnType<typeof applicationPinia>;
}) {
  const store = useMagasin(useCctvStore(magasin));
  const view = store.view as Any | null;
  const calEdit = store.calEdit as Any | null;
  const edit = calEdit?.field === field ? calEdit : null;
  const input = React.useRef<HTMLInputElement>(null);

  // The draft belongs to the person once the input exists: the starting value
  // is set on mount only, since re-renders would write it back.
  React.useEffect(() => {
    const el = input.current;
    if (!el || !edit) return;
    if (el.value !== String(edit.value)) el.value = String(edit.value);
    el.focus();
    el.select();
    // Native listeners, as Vue's `@keydown`/`@blur` were: the controls own
    // the commit and the cancel, and a test dispatches the same events.
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Enter')
        edit.finish?.(true, (event.target as HTMLInputElement).value);
      else if (event.key === 'Escape') {
        event.preventDefault();
        edit.finish?.(false);
      }
      event.stopPropagation();
    };
    const onBlur = (event: Event) =>
      edit.finish?.(true, (event.target as HTMLInputElement).value);
    el.addEventListener('keydown', onKey);
    el.addEventListener('blur', onBlur);
    return () => {
      el.removeEventListener('keydown', onKey);
      el.removeEventListener('blur', onBlur);
    };
  }, [edit?.id]);

  return (
    <button
      className="cctv-cal-value"
      data-cal-field={field}
      disabled={edit ? false : Boolean(view?.calibration.disabled)}
    >
      {edit ? (
        <>
          {edit.label}
          <input
            key={edit.id}
            ref={input}
            type="number"
            className="gev-field gev-field--inline cctv-cal-input"
            step={edit.step}
            aria-label={edit.ariaLabel}
            onClick={(event) => event.stopPropagation()}
          />
        </>
      ) : (
        <>{view?.calibration.values[field] ?? `${t(label)} --`}</>
      )}
    </button>
  );
}

/**
 * The CCTV panel body, as `CctvPanel.vue` drew it: the stage, the source badge,
 * the camera toolbar and picker, the toggles, the calibration card and the
 * scene summary. CctvControls binds the controls by id and draws the live
 * video into the canvas.
 */
export function PanneauCctv({ pinia }: { pinia?: unknown }) {
  const magasin = (pinia ?? applicationPinia()) as ReturnType<
    typeof applicationPinia
  >;
  const store = useMagasin(useCctvStore(magasin));
  const view = store.view as Any | null;
  const frame = store.frame as Any | null;
  const live = Boolean(store.live);
  const sourceBadge = store.sourceBadge as Any | null;
  const summary = store.summary as string | null;
  const picker = store.picker as Any | null;

  const [cameraQuery, setCameraQuery] = React.useState('');
  const [cameraSource, setCameraSource] = React.useState('');
  // A published site has no server to stream from: say so once, in a calm
  // line, instead of the red "source unavailable" a failed frame paints.
  const [sansServeur, setSansServeur] = React.useState(false);
  React.useEffect(() => {
    void serveurAbsent().then((absent) => {
      if (absent) setSansServeur(true);
    });
  }, []);
  const select = React.useRef<HTMLSelectElement>(null);
  const appliedPick = React.useRef<Any>(undefined);
  // Re-read with each publish: source labels and statuses live on the layer's
  // camera records, not on the picker's `{value, label}` options.
  const records = recordsOf(picker);
  const options = optionsOf(picker);
  const sourceChoices = sourceOptions(picker, records);
  const visible = visibleCameras(picker, records, cameraQuery, cameraSource);
  const healthCounts = health(records);

  // Apply the controls' selection when they publish a new one. The panel
  // re-renders for unrelated reasons, so the last applied selection is kept:
  // a pending pick the person made with the keyboard stays until the controls
  // answer with a new one.
  React.useEffect(() => {
    const el = select.current;
    const selection = picker?.selection;
    if (!el || !selection) return;
    if (appliedPick.current === selection) return;
    appliedPick.current = selection;
    if ('value' in selection) {
      if (el.value !== selection.value) el.value = selection.value;
    } else if (el.selectedIndex !== selection.index) {
      el.selectedIndex = selection.index;
    }
  });

  return (
    <div className="cyber-panel-body ui-scroll bib-contrat" data-rail-scroller="">
      <div
        id="cctv-frame-wrap"
        className={[
          'cctv-frame-wrap',
          frame?.wrapLoading ? 'loading' : '',
          frame?.hasFrame ? 'has-frame' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <span className="cctv-frame-caption" aria-hidden="true">
          {t('ACQUIRING FRAME')}
        </span>
        <img
          id="cctv-frame"
          alt="CCTV feed frame"
          className={frame?.hasFrame ? 'active' : undefined}
          src={frame?.src || undefined}
          hidden={live}
          {...(frame
            ? {
                'data-camera-id': frame.cameraId,
                'data-current-src': frame.currentSrc,
                'data-loading': frame.loading ? 'true' : '',
                'data-error': frame.error ? 'true' : '',
              }
            : {})}
        />
        <canvas id="cctv-video" className="cctv-frame" hidden={!live}></canvas>
      </div>
      {/* A published site gets the frame's HTML error; the calm line below
          carries the message, so the red badge stays out of the way. */}
      {sansServeur && frame?.error ? null : (
        <span
          id="cctv-source-badge"
          className="ui-badge gev-status-badge ui-badge--neutral"
          role="status"
          aria-live="polite"
          {...(sourceBadge ? { 'data-frame-state': sourceBadge.state } : {})}
        >
          {sourceBadge?.label ?? t('SOURCE · UNKNOWN')}
        </span>
      )}
      {frame?.error ? (
        <div
          id="cctv-frame-error"
          className={sansServeur ? 'ui-empty' : 'ui-empty cctv-frame-error'}
          role={sansServeur ? 'status' : 'alert'}
        >
          {sansServeur
            ? t(PHRASE_IMAGES_SANS_SERVEUR)
            : activeLabel(picker)
              ? `${activeLabel(picker)} · ${t('Source unavailable')}`
              : t('Source unavailable')}
        </div>
      ) : null}
      <div id="cctv-meta">
        {view?.meta ?? t('Enable CCTV to load camera intersections')}
      </div>
      <div className="cctv-controls">
        <BoutonUi
          className="scene-btn"
          pressed={Boolean(view?.enabled)}
          pressedClass="active"
          id="cctv-enable-btn"
        >
          {view?.enabled ? t('CCTV ON') : t('CCTV OFF')}
        </BoutonUi>
        <BoutonUi
          id="cctv-nearest-btn"
          className="gev-action-button scene-btn"
          disabled={Boolean(view?.navDisabled)}
        >
          {t('NEAREST')}
        </BoutonUi>
      </div>
      <div className="cctv-camera-block">
        <div className="cctv-camera-tools">
          <input
            id="cctv-camera-search"
            className="gev-field cctv-camera-search"
            type="search"
            autoComplete="off"
            placeholder={t('Search')}
            aria-label={t('CCTV camera')}
            value={cameraQuery}
            disabled={!options.length}
            onChange={(event) => setCameraQuery(event.target.value)}
          />
          {sourceChoices.length > 1 ? (
            <select
              id="cctv-camera-source"
              className="gev-field cctv-camera-source"
              aria-label={t('Source')}
              value={cameraSource}
              onChange={(event) => setCameraSource(event.target.value)}
            >
              <option value="">—</option>
              {sourceChoices.map((source) => (
                <option key={source} value={source}>
                  {source}
                </option>
              ))}
            </select>
          ) : null}
          {cameraQuery || cameraSource ? (
            <BoutonUi
              id="cctv-camera-clear"
              className="gev-action-button scene-btn"
              onClick={() => {
                setCameraQuery('');
                setCameraSource('');
              }}
            >
              {t('Clear')}
            </BoutonUi>
          ) : null}
        </div>
        <div className="cctv-controls">
          <BoutonUi
            id="cctv-prev-btn"
            className="gev-action-button scene-btn"
            disabled={Boolean(view?.navDisabled)}
          >
            {t('PREV')}
          </BoutonUi>
          <select
            ref={select}
            id="cctv-camera-select"
            className="gev-field"
            aria-label={t('CCTV camera')}
            aria-describedby="cctv-camera-count"
            aria-keyshortcuts="ArrowUp ArrowDown Home End Enter"
            disabled={
              !options.length || Boolean(picker?.disabled)
            }
          >
            {visible.map(
              (option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ),
            )}
            {picker?.note ? (
              <option value="" disabled data-cctv-outside="">
                {picker.note}
              </option>
            ) : null}
          </select>
          <BoutonUi
            id="cctv-next-btn"
            className="gev-action-button scene-btn"
            disabled={Boolean(view?.navDisabled)}
          >
            {t('NEXT')}
          </BoutonUi>
        </div>
        <div
          id="cctv-camera-count"
          className="cctv-camera-count"
          role="status"
          aria-live="polite"
        >
          <span className="cctv-camera-count-filtered" title={t('Cameras')}>
            {visible.length} / {options.length}
          </span>
          {healthCounts.total ? (
            <span className="cctv-camera-health">
              <span
                className="ui-chip ui-mono cctv-camera-health-ok"
                title={t('Source')}
              >
                {healthCounts.ok}
              </span>
              <span
                className="ui-chip ui-mono cctv-camera-health-failed"
                title={t('Source unavailable')}
              >
                {healthCounts.failed}
              </span>
            </span>
          ) : null}
        </div>
        {!picker ? (
          <div className="ui-empty cctv-camera-empty">{t('LOADING')}</div>
        ) : !options.length ? (
          <div className="ui-empty cctv-camera-empty" role="status">
            {view?.enabled
              ? t('No cameras available in catalog.')
              : t('Enable CCTV to load camera intersections')}
          </div>
        ) : null}
      </div>
      <div className="cctv-controls">
        <BoutonUi
          id="cctv-focus-btn"
          className="gev-action-button scene-btn"
          disabled={Boolean(view?.focusDisabled)}
        >
          {t('FOCUS')}
        </BoutonUi>
        <BoutonUi
          className="scene-btn"
          pressed={Boolean(view?.coverage?.active)}
          pressedClass="active"
          id="cctv-coverage-btn"
          disabled={Boolean(view?.toggleDisabled)}
        >
          {view?.coverage?.text ?? t('COVERAGE OFF')}
        </BoutonUi>
        <BoutonUi
          className="scene-btn"
          pressed={Boolean(view?.autoHop?.active)}
          pressedClass="active"
          id="cctv-auto-hop-btn"
          disabled={Boolean(view?.toggleDisabled)}
        >
          {view?.autoHop?.text ?? t('AUTO HOP OFF')}
        </BoutonUi>
      </div>
      <div className="cctv-controls">
        <BoutonUi
          className="scene-btn"
          pressed={Boolean(view?.projection?.active)}
          pressedClass="active"
          id="cctv-projection-btn"
          disabled={Boolean(view?.toggleDisabled)}
        >
          {view?.projection?.text ?? t('PROJECTION ON')}
        </BoutonUi>
        <span
          id="cctv-quality-chip"
          className="ui-badge gev-status-badge ui-badge--neutral gev-status-badge--box"
          {...(view?.quality?.calBadge != null
            ? { 'data-cal-badge': view.quality.calBadge }
            : {})}
        >
          {view?.quality?.label ?? t('CAL · {badge}', { badge: '--' })}
        </span>
      </div>
      <div className="cctv-calibration-block">
        <div className="cctv-calibration-header">
          <div className="cctv-summary-label">{t('CALIBRATION')}</div>
          <BoutonUi
            className="scene-btn"
            pressed={Boolean(view?.calibration?.adjust?.active)}
            pressedClass="active"
            id="cctv-adjust-btn"
            title={t(
              'Drag the camera in the world: rings rotate, arrows move, handles set range/FOV',
            )}
            disabled={Boolean(view?.calibration?.disabled)}
          >
            {view?.calibration?.adjust?.text ?? t('ADJUST')}
          </BoutonUi>
        </div>
        <div
          id="cctv-cal-readout"
          className="cctv-cal-readout"
          aria-label={t('Camera pose — click a value to type')}
        >
          <ValeurCal field="heading" label="HDG" magasin={magasin} />
          <ValeurCal field="pitch" label="PITCH" magasin={magasin} />
          <ValeurCal field="fov" label="FOV" magasin={magasin} />
          <ValeurCal field="range" label="RANGE" magasin={magasin} />
          <ValeurCal field="height" label="HGT" magasin={magasin} />
          <ValeurCal field="north" label="ΔN" magasin={magasin} />
          <ValeurCal field="east" label="ΔE" magasin={magasin} />
        </div>
        <div className="cctv-controls cctv-calibration-actions">
          <BoutonUi
            id="cctv-calib-save-btn"
            className="gev-action-button scene-btn"
            disabled={Boolean(view?.calibration?.disabled)}
          >
            {t('SAVE CAL')}
          </BoutonUi>
          <BoutonUi
            id="cctv-calib-reset-btn"
            className="gev-action-button scene-btn"
            disabled={Boolean(view?.calibration?.disabled)}
          >
            {t('RESET CAL')}
          </BoutonUi>
        </div>
      </div>
      <div className="cctv-summary-label">{t('SCENE SUMMARY')}</div>
      <div id="cctv-summary">
        {summary ??
          t('Enable CCTV to start camera-linked intelligence summaries.')}
      </div>
    </div>
  );
}
