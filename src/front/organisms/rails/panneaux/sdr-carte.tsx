import * as React from 'react';
import { t } from '../../../../i18n/index.js';
import { localSdrGainOptionLabel } from '../../../../ui/localSdrPresentation.js';
import { R820T_GAIN_STEPS_DB } from '../../../../sdr/gain.js';
import { useRadioStore } from '../../../../ui/stores/radio.js';
import { applicationPinia } from '../../../../ui/vueRuntime.js';
import { BoutonUi } from '../../../molecules/bouton-ui.tsx';
import { CurseurUi } from '../../../molecules/curseur-ui.tsx';
import { SelectUi } from '../../../molecules/select-ui.tsx';
import { useMagasin } from '../../../lib/pont.ts';

type Any = Record<string, any>;

const GAINS = R820T_GAIN_STEPS_DB.map((gain) => gain.toFixed(1));

/**
 * The local RTL-SDR card in the Radio panel, as `SdrCard.vue` renders it.
 *
 * LocalSdrControls presents it and publishes it; until it does, the card shows
 * its initial markup. Its controls reach `LocalSdrControls` through the store.
 * The frequency field takes the published value only while it does not have
 * focus, and takes it back on blur, as `v-field-value` did.
 */
export function CarteSdr({ pinia }: { pinia?: unknown }) {
  const magasin = (pinia ?? applicationPinia()) as ReturnType<typeof applicationPinia>;
  const store = useMagasin(useRadioStore(magasin));
  const act = store.act as (name: string, ...args: Any[]) => any;
  const sdr = store.sdr as Any | null;
  const frequency = React.useRef<HTMLInputElement>(null);

  const takeFrequency = (allowFocused = false) => {
    const input = frequency.current;
    if (!input || !sdr || sdr.frequency == null) return;
    if (!allowFocused && input === input.ownerDocument.activeElement) return;
    if (input.value !== String(sdr.frequency)) input.value = String(sdr.frequency);
  };
  React.useEffect(() => {
    takeFrequency();
  });

  const tune = () => {
    const input = frequency.current;
    if (input) act('tuneSdr', input.value);
  };

  return (
    <div
      id="sdr-radio-card"
      className="sdr-radio-card"
      role="group"
      aria-label={t('Local RTL-SDR receiver')}
    >
      <div className="sdr-radio-heading">
        <strong>{t('LOCAL RTL-SDR')}</strong>
        <span
          id="sdr-connection-state"
          className={sdr?.connectionActive ? 'active' : undefined}
        >
          {sdr ? sdr.connectionLabel : 'NO USB'}
        </span>
      </div>
      <p>
        {t(
          'Chrome/Edge · WebUSB · one local tuner shared by FM and the Local ADS-B layer.',
        )}
      </p>
      <div className="sdr-radio-actions">
        <BoutonUi
          id="sdr-connect-btn"
          className="panel-layer-toggle"
          pressed={sdr?.connectPressed ?? false}
          pressedClass="active"
          disabled={sdr?.connectDisabled}
          onClick={() => act('toggleSdrConnection')}
        >
          {sdr ? sdr.connectLabel : t('CONNECT')}
        </BoutonUi>
        <button
          id="sdr-locate-btn"
          className={sdr?.locateActive ? 'active' : undefined}
          type="button"
          title={t('Use your location for faster ADS-B position decoding')}
          disabled={sdr?.locateDisabled}
          onClick={() => act('locateSdr')}
        >
          {sdr ? sdr.locateLabel : t('LOCATE')}
        </button>
        <button
          id="sdr-change-device-btn"
          type="button"
          title={t('Choose a different RTL-SDR or receiver channel')}
          disabled={sdr?.changeDeviceDisabled}
          onClick={() => act('changeSdrDevice')}
        >
          {t('CHANGE DEVICE')}
        </button>
      </div>
      <div
        className="sdr-mode-row"
        role="group"
        aria-label={t('RTL-SDR receiver mode')}
      >
        <BoutonUi
          id="sdr-mode-fm-btn"
          pressed={sdr ? sdr.fmActive : true}
          pressedClass="active"
          disabled={sdr?.modeDisabled}
          translate="no"
          onClick={() => act('setSdrMode', 'fm')}
        >
          FM
        </BoutonUi>
        <BoutonUi
          id="sdr-mode-adsb-btn"
          pressed={sdr?.adsbActive ?? false}
          pressedClass="active"
          disabled={sdr?.modeDisabled}
          translate="no"
          onClick={() => act('setSdrMode', 'adsb')}
        >
          ADS-B · 1090
        </BoutonUi>
      </div>
      <div className="sdr-gain-row">
        <label htmlFor="sdr-gain-select">{t('GAIN')}</label>
        <SelectUi
          className="gev-field"
          id="sdr-gain-select"
          aria-label={t('RTL-SDR tuner gain for the current mode')}
          disabled={sdr?.gainDisabled}
          value={sdr ? sdr.gain : 'auto'}
          onChange={(value) => act('setSdrGain', value)}
        >
          <option value="auto">{t('AUTO')}</option>
          {GAINS.map((gain) => (
            <option key={gain} value={gain} translate="no">
              {localSdrGainOptionLabel(gain)}
            </option>
          ))}
        </SelectUi>
      </div>
      <div
        id="sdr-adsb-stats"
        className="sdr-adsb-stats"
        role="status"
        aria-live="off"
        hidden={sdr ? sdr.statsHidden : true}
      >
        <span>
          <output id="sdr-stat-rate">{sdr ? sdr.stats.rate : '--'}</output>{' '}
          <span>{t('MSG/S')}</span>
        </span>
        <span>
          <output id="sdr-stat-heard">{sdr ? sdr.stats.heard : '0'}</output>{' '}
          <span>{t('HEARD')}</span>
        </span>
        <span>
          <output id="sdr-stat-positioned">
            {sdr ? sdr.stats.positioned : '0'}
          </output>{' '}
          <span>{t('POSITIONED')}</span>
        </span>
        <span translate="no">
          IQ <output id="sdr-stat-iq">{sdr ? sdr.stats.iq : '--'}</output>
        </span>
      </div>
      <div className="sdr-frequency-row">
        <label htmlFor="sdr-frequency-input">{t('FM MHZ')}</label>
        <input
          ref={frequency}
          className="gev-field"
          id="sdr-frequency-input"
          type="number"
          min="87.5"
          max="108"
          step="0.1"
          defaultValue="98.5"
          inputMode="decimal"
          disabled={sdr?.frequencyDisabled}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            tune();
          }}
          onBlur={() => takeFrequency(true)}
        />
        <button
          id="sdr-tune-btn"
          type="button"
          disabled={sdr?.tuneDisabled}
          onClick={tune}
        >
          {t('TUNE')}
        </button>
      </div>
      <div
        className="sdr-seek-row"
        role="group"
        aria-label={t('Seek broadcast FM stations')}
      >
        <button
          id="sdr-seek-back-btn"
          type="button"
          disabled={sdr ? sdr.seekDisabled : true}
          onClick={() => act('seekSdr', -1)}
        >
          {t('◀ SEEK')}
        </button>
        <button
          id="sdr-seek-forward-btn"
          type="button"
          disabled={sdr ? sdr.seekDisabled : true}
          onClick={() => act('seekSdr', 1)}
        >
          {t('SEEK ▶')}
        </button>
      </div>
      <label className="radio-volume-row" htmlFor="sdr-volume">
        <span>{t('SDR VOL')}</span>
        <CurseurUi
          id="sdr-volume"
          hold
          min={0}
          max={100}
          aria-label={t('Local SDR volume')}
          disabled={sdr?.volumeDisabled}
          value={sdr ? sdr.volume : 80}
          onValue={(value) => act('setSdrVolume', value)}
        />
        <output
          id="sdr-volume-value"
          className="gev-slider-value"
          htmlFor="sdr-volume"
        >
          {sdr ? sdr.volumeText : '80%'}
        </output>
      </label>
      <div
        id="sdr-status"
        className={
          sdr?.statusError
            ? 'radio-playback-state error'
            : 'radio-playback-state'
        }
        role="status"
        aria-live="polite"
      >
        {sdr ? sdr.statusText : t('Connect an RTL-SDR to begin.')}
      </div>
      <div
        id="sdr-feed-status"
        className="sdr-feed-status"
        role="status"
        aria-live="off"
        hidden={sdr ? sdr.feedLine === null : true}
      >
        {sdr?.feedLine ?? ''}
      </div>
    </div>
  );
}
