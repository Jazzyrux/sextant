import * as React from 'react';
import { t } from '../../../../i18n/index.js';
import { useStreetLevelStore } from '../../../../ui/stores/streetLevel.js';
import { applicationPinia } from '../../../../ui/vueRuntime.js';
import { useMagasin } from '../../../lib/pont.ts';
import { BoutonUi } from '../../../molecules/bouton-ui.tsx';
import { PucesRail } from '../../../molecules/rail/puces-rail.tsx';
import { SegmenteUi } from '../../../molecules/segmente-ui.tsx';

type Any = Record<string, any>;

/**
 * The Street Level panel body, as `StreetLevelPanel.vue` drew it: the viewer,
 * its bar and image line, the provider chips, the key error, the filters and
 * the coverage line. StreetLevelControls binds the controls by id and owns the
 * viewer, EXPAND and the popover.
 */
export function PanneauStreetLevel({ pinia }: { pinia?: unknown }) {
  const magasin = (pinia ??
    applicationPinia()) as ReturnType<typeof applicationPinia>;
  const store = useMagasin(useStreetLevelStore(magasin));
  const view = store.view as Any | null;
  const expanded = store.expanded as boolean | null;
  const expandAvailable = store.expandAvailable as boolean;
  const embedOverlay = store.embedOverlay as boolean;

  const viewer = (view?.viewer ?? {
    open: false,
    loading: false,
    renderMode: 'letterbox',
    renderModes: true,
  }) as Any;
  const shows = (view?.filterControls ?? { pano: true, since: true }) as {
    pano: boolean;
    since: boolean;
  };
  const pano = (view?.filter.pano ?? 'all') as string;

  const renderModeOptions = [
    {
      value: 'letterbox',
      label: t('FIT'),
      attrs: {
        'data-sl-render': 'letterbox',
        title: t(
          'Fit: show the whole photo, with dark bars where its shape differs from the frame',
        ),
      },
    },
    {
      value: 'fill',
      label: t('FILL'),
      attrs: {
        'data-sl-render': 'fill',
        title: t('Fill: fill the frame edge to edge, cropping the photo'),
      },
    },
  ];
  const panoOptions = [
    { value: 'all', label: t('ALL'), attrs: { 'data-sl-pano': 'all' } },
    { value: 'pano', label: '360°', attrs: { 'data-sl-pano': 'pano' } },
    { value: 'flat', label: t('FLAT'), attrs: { 'data-sl-pano': 'flat' } },
  ];

  // The image line and OPEN keep what they last showed while hidden.
  const imageRef = React.useRef<Any>({
    captionLeft: '',
    captionRight: '',
    link: null,
    href: '#',
    linkLabel: '',
  });
  if (view?.viewer.open) {
    const { captionLeft, captionRight, link, linkLabel } = view.viewer;
    imageRef.current = {
      captionLeft,
      captionRight,
      link,
      href: link || imageRef.current.href,
      linkLabel: linkLabel || imageRef.current.linkLabel,
    };
  }
  const image = imageRef.current;
  // The page's placeholder, hidden until the controls name the providers.
  const nearestRef = React.useRef<Any>({
    label: 'OPEN STREET VIEW', // i18n-ignore: never shown before it is replaced
    title: '',
    disabled: false,
  });
  if (view?.nearest.visible) nearestRef.current = view.nearest;
  const nearest = nearestRef.current;

  // SINCE: the readout follows the thumb; the window is recorded on release.
  const [sinceLabel, setSinceLabel] = React.useState(t('ANY DATE'));
  const sinceEl = React.useRef<HTMLInputElement>(null);
  const placedSince = React.useRef<Any>(undefined);
  const stop = (input: HTMLInputElement) => Number(input.value) || 0;
  /**
   * Each new presentation places the thumb, as the controls' renders did, but
   * never under the user's hand; the readout's own updates leave it alone.
   * Once the thumb is at the presented window, the readout shows it in full.
   */
  const since = view?.since ?? null;
  // A layout effect: a publish renders synchronously, and the readout must be
  // there when the render returns, as the Vue component's `updated` hook was.
  React.useLayoutEffect(() => {
    if (!since || since === placedSince.current) return;
    placedSince.current = since;
    const el = sinceEl.current;
    const index = String(since.index);
    if (el && document.activeElement !== el && el.value !== index)
      el.value = index;
    if (el && el.value === index) setSinceLabel(since.label);
  });

  // Native listeners, as Vue's `@input`/`@change` were: the slider is
  // uncontrolled, so React must not rewrite its value on each render.
  React.useLayoutEffect(() => {
    const el = sinceEl.current;
    if (!el) return;
    const onInput = () =>
      setSinceLabel(
        (current) => store.describeSinceStop(stop(el)) || current,
      );
    const onChange = () => store.act('setSinceStop', stop(el));
    el.addEventListener('input', onInput);
    el.addEventListener('change', onChange);
    return () => {
      el.removeEventListener('input', onInput);
      el.removeEventListener('change', onChange);
    };
  }, [store]);

  return (
    <div id="sl-body" className="sl-body bib-contrat">
      <div id="sl-viewer-wrap" className="sl-viewer-wrap" hidden={!viewer.open}>
        <div className="sl-viewer-bar">
          <div className="sl-viewer-tools">
            <BoutonUi
              id="sl-viewer-expand"
              className="scene-btn"
              hidden={!expandAvailable}
              pressed={Boolean(expanded)}
              label={
                expanded === null ? undefined : expanded ? t('Shrink') : t('Expand')
              }
              title={t('Show the street-level view full screen (Esc shrinks it)')}
            >
              <span className="sl-btn-icon" aria-hidden="true">
                {expanded ? '⤡' : '⤢'}
              </span>
              <span className="sl-btn-text">
                {expanded ? t('SHRINK') : t('EXPAND')}
              </span>
            </BoutonUi>
            <SegmenteUi
              className="sl-seg"
              itemClass="sl-seg-btn"
              activeClass="is-active"
              keyboard="radio"
              hidden={!viewer.renderModes}
              label={t('Image fit')}
              options={renderModeOptions}
              modelValue={viewer.renderMode}
              onSelect={(value) => store.act('setRenderMode', value)}
            />
          </div>
          <div className="sl-viewer-tools sl-viewer-tools-right">
            <button
              id="sl-viewer-close"
              className="sl-viewer-x"
              type="button"
              title={t('Close the image and deselect it on the map')}
              aria-label={t('Close the street-level image')}
            >
              ×
            </button>
          </div>
        </div>
        <div
          id="sl-viewer-error"
          className="sl-error"
          role="alert"
          hidden={!(embedOverlay || Boolean(expanded)) || !view?.error}
        >
          <span aria-hidden="true">⚠</span> {view?.error || ''}
        </div>
        <div className="sl-viewer-stage">
          <div
            id="sl-viewer-placeholder"
            className="sl-viewer-placeholder"
            hidden={!viewer.loading}
          ></div>
          <div
            id="sl-viewer"
            className="sl-viewer"
            aria-label={t('Street-level viewer')}
          ></div>
        </div>
        <div id="sl-image-meta" className="sl-image-meta">
          <span id="sl-image-by" className="sl-image-by">
            {image.captionLeft}
          </span>
          <span className="sl-image-right">
            <span id="sl-image-when" className="sl-image-when">
              {image.captionRight}
            </span>
            <a
              id="sl-image-link"
              className="sl-image-link"
              href={image.href}
              target="_blank"
              rel="noopener noreferrer"
              title={t("Open this image on the provider's site")}
              hidden={!image.link}
            >
              {image.linkLabel}
            </a>
          </span>
        </div>
      </div>
      <div className="sl-providers" role="group" aria-label={t('Imagery providers')}>
        <span className="cctv-summary-label">{t('PROVIDERS')}</span>
        <div id="sl-provider-chips" className="sl-chips">
          <PucesRail chips={view ? view.providers : []} />
        </div>
      </div>
      <div
        id="sl-error"
        className="sl-error"
        role="alert"
        hidden={embedOverlay || Boolean(expanded) || !view?.error}
      >
        <span aria-hidden="true">⚠</span>{' '}
        <span id="sl-error-text">{view?.error || ''}</span>
      </div>
      {/* A missing key gates the filters only: the chips above stay focusable
          so their tooltip can say how to add the key. */}
      <fieldset
        id="sl-controls"
        className="sl-controls"
        disabled={Boolean(view?.controlsDisabled)}
        hidden={!shows.pano && !shows.since}
      >
        <div
          id="sl-pano-row"
          className="sl-filters"
          hidden={!shows.pano}
          role="group"
          aria-label={t('Imagery filters')}
        >
          <span className="cctv-summary-label">{t('IMAGERY')}</span>
          <SegmenteUi
            className="sl-seg"
            itemClass="sl-seg-btn"
            activeClass="is-active"
            keyboard="radio"
            disabled={Boolean(view?.controlsDisabled)}
            label={t('Panorama filter')}
            options={panoOptions}
            modelValue={pano}
            onSelect={(value) => store.act('setPano', value)}
          />
        </div>
        <div id="sl-since-row" className="sl-since" hidden={!shows.since}>
          <label className="cctv-summary-label" htmlFor="sl-since">
            {t('SINCE')}
          </label>
          <input
            id="sl-since"
            ref={sinceEl}
            className="gev-quantitative-slider sl-range"
            type="range"
            min="0"
            max="8"
            step="1"
            defaultValue="0"
            aria-valuetext={sinceLabel}
            aria-describedby="sl-since-label sl-since-note"
          />
          <span className="sl-since-value">
            <output
              id="sl-since-label"
              className="sl-since-label"
              htmlFor="sl-since"
            >
              {sinceLabel}
            </output>
            <small
              id="sl-since-note"
              className="sl-since-note"
              hidden={!view?.sinceNote}
            >
              {view?.sinceNote || ''}
            </small>
          </span>
        </div>
      </fieldset>
      {/* The hint says how to open imagery; the button does it without a pointer. */}
      <div className="sl-meta-row">
        <div id="sl-coverage-meta" className="sl-meta">
          {view?.meta ?? ''}
        </div>
        <BoutonUi
          id="sl-nearest-btn"
          className="scene-btn sl-nearest-btn"
          type="button"
          hidden={!view?.nearest.visible}
          title={nearest.title || undefined}
          disabled={nearest.disabled}
        >
          {nearest.label}
        </BoutonUi>
      </div>
    </div>
  );
}
