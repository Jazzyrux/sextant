import * as React from 'react';
import { t } from '../../../../i18n/index.js';
import { buildRadioTunerTicks } from '../../../../ui/radioTunerModel.js';
import { useRadioStore } from '../../../../ui/stores/radio.js';
import { applicationPinia } from '../../../../ui/vueRuntime.js';
import { useMagasin } from '../../../lib/pont.ts';

type Any = Record<string, any>;

/**
 * The Radio panel's directory tuner, as `RadioTuner.vue` renders it.
 *
 * RadioControls owns the drag and publishes the band, the readouts, the
 * slider and where the needle sits. The tick tape is laid out here against the
 * dial's width; a hidden dial has no width, so the last real width is kept and
 * no ticks are drawn before there is one.
 */
export function TunerRadio({ pinia }: { pinia?: unknown }) {
  const magasin = (pinia ?? applicationPinia()) as ReturnType<typeof applicationPinia>;
  const store = useMagasin(useRadioStore(magasin));
  const act = store.act as (name: string, ...args: Any[]) => any;
  const tuner = store.tuner as Any | null;

  const dial = React.useRef<HTMLDivElement>(null);
  const slider = React.useRef<HTMLInputElement>(null);
  const [dialWidth, setDialWidth] = React.useState(0);

  React.useEffect(() => {
    const node = dial.current;
    if (!node) return;
    const measure = () => {
      const width = node.getBoundingClientRect().width ?? 0;
      if (width > 0) setDialWidth(width);
    };
    measure();
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // The slider takes the published slot only when it differs, as
  // `v-range-value` did.
  React.useEffect(() => {
    const input = slider.current;
    if (!input || !tuner) return;
    const next = String(tuner.slot ?? 0);
    if (input.value !== next) input.value = next;
  });

  const tape =
    tuner && dialWidth > 0
      ? buildRadioTunerTicks(tuner.coordinate, tuner.count, dialWidth)
      : null;

  const rootStyle: Record<string, string> = {};
  if (tuner?.ratio != null) rootStyle['--radio-tuner-ratio'] = String(tuner.ratio);

  return (
    <div
      id="radio-tuner"
      className={[
        'radio-tuner',
        tuner?.static ? 'is-static' : '',
        tuner?.dragging ? 'is-dragging' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      hidden={tuner ? !tuner.available : true}
      style={
        tuner?.ratio == null ? undefined : (rootStyle as React.CSSProperties)
      }
    >
      <div className="radio-tuner-header">
        <span
          className="ui-badge gev-status-badge ui-badge--neutral"
          id="radio-tuner-band-label"
        >
          {tuner?.band ?? t('DIRECTORY BAND')}
        </span>
        <output id="radio-tuner-value" htmlFor="radio-tuner-slider">
          {tuner?.value ?? t('DRAG TO TUNE')}
        </output>
      </div>
      <div
        className="radio-tuner-steps"
        role="group"
        aria-label={t('Tune available internet radio stations')}
      >
        <button
          id="radio-tuner-step-prev"
          type="button"
          className="radio-tuner-step"
          disabled={tuner ? !tuner.available : true}
          aria-label={t('Previous filtered station')}
          onClick={() => act('tunerStep', -1)}
        >
          <span aria-hidden="true">−</span>
        </button>
        <span className="radio-tuner-step-rule" aria-hidden="true"></span>
        <button
          id="radio-tuner-step-next"
          type="button"
          className="radio-tuner-step"
          disabled={tuner ? !tuner.available : true}
          aria-label={t('Next filtered station')}
          onClick={() => act('tunerStep', 1)}
        >
          <span aria-hidden="true">+</span>
        </button>
      </div>
      <div ref={dial} className="radio-tuner-dial">
        <div
          className="radio-tuner-scale"
          aria-hidden="true"
                    style={
            tape
              ? ({
                  '--radio-tuner-tick-pitch': `${tape.pitchPx}px`,
                } as React.CSSProperties)
              : undefined
          }
        >
          {(tape?.ticks ?? []).map((tick: Any, index: number) => (
            <span
              key={index}
              className={
                tick.current ? 'radio-tuner-tick is-current' : 'radio-tuner-tick'
              }
              style={{ left: `${tick.xPx}px` }}
              data-station-index={tick.stationIndex}
            >
              {tick.label}
            </span>
          ))}
        </div>
        <div id="radio-tuner-needle" className="radio-tuner-needle" aria-hidden="true"></div>
        <input
          ref={slider}
          id="radio-tuner-slider"
          type="range"
          min={0}
          max={tuner ? tuner.max : 0}
          step={1}
          defaultValue={0}
          onPointerDown={(event) => act('tunerPointerDown', event)}
          onPointerMove={(event) => act('tunerPointerMove', event)}
          onPointerUp={(event) => act('tunerPointerUp', event)}
          onPointerCancel={(event) => act('tunerPointerCancel', event)}
          onLostPointerCapture={(event) => act('tunerLostPointerCapture', event)}
          onKeyDown={(event) => act('tunerKeyDown', event)}
          onKeyUp={(event) => act('tunerKeyUp', event)}
          onInput={() => act('tunerInput')}
          onChange={() => act('tunerChange')}
          onBlur={() => act('tunerBlur')}
          aria-label={t('Tune available internet radio stations')}
          aria-valuetext={tuner?.valuetext ?? t('No station available')}
          aria-keyshortcuts="ArrowLeft ArrowRight Home End PageUp PageDown"
          disabled={tuner ? !tuner.available : true}
        />
      </div>
      <div className="radio-tuner-readout">
        <span id="radio-tuner-station">
          {tuner?.station ?? t('ALL · DRAG THE NEEDLE')}
        </span>
        <span>{t('SNAPS TO AVAILABLE STATIONS')}</span>
      </div>
    </div>
  );
}
