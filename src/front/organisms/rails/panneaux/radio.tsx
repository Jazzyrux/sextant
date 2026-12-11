import * as React from 'react';
import { t } from '../../../../i18n/index.js';
import {
  clampRadioStationCursor,
  filterRadioStations,
  moveRadioStationCursor,
} from '../../../../ui/radioStationSearch.js';
import { useRadioStore } from '../../../../ui/stores/radio.js';
import { applicationPinia } from '../../../../ui/vueRuntime.js';
import { BoutonUi } from '../../../molecules/bouton-ui.tsx';
import { CurseurUi } from '../../../molecules/curseur-ui.tsx';
import { PanneauRail } from '../../../molecules/rail/panneau-rail.tsx';
import { SelectUi } from '../../../molecules/select-ui.tsx';
import { useMagasin } from '../../../lib/pont.ts';
import { CarteSdr } from './sdr-carte.tsx';
import { TunerRadio } from './radio-tuner.tsx';

type Any = Record<string, any>;

const PRESET_LIMIT = 40;

/**
 * The Radio panel inside Context, as `RadioPanel.vue` renders it.
 *
 * RadioControls presents the directory row, station card, search, transport,
 * volume and playback line; until it does, the panel shows its initial
 * markup. The local RTL-SDR card is its own component; the tuner is a port of
 * `RadioTuner.vue`. Every control calls `RadioControls` through the store.
 */
export function PanneauRadio({ pinia }: { pinia?: unknown }) {
  const magasin = (pinia ?? applicationPinia()) as ReturnType<typeof applicationPinia>;
  const store = useMagasin(useRadioStore(magasin));
  const act = store.act as (name: string, ...args: Any[]) => any;
  const radio = store.view as Any | null;
  const sdr = store.sdr as Any | null;
  const sdrConnected = sdr?.connectionActive ?? null;

  // Station search: the panel searches the same bounded directory the tuner
  // tunes, and a row picks that station through RadioControls.
  const [query, setQuery] = React.useState('');
  const [curseur, setCurseur] = React.useState(0);
  const directory = (radio?.directory as Any[] | undefined) ?? [];
  const counts = (radio?.counts as Any | undefined) ?? { visible: 0, total: 0 };
  const presetsReady = directory.length > 0;
  const presets = filterRadioStations(directory, query, PRESET_LIMIT);
  // The cursor follows a list that shrank after a new query.
  const cursor = presets.length ? clampRadioStationCursor(curseur, presets.length) : -1;
  const activePresetId =
    presets.length && cursor >= 0
      ? `radio-preset-${presets[cursor]?.id ?? ''}`
      : undefined;

  const choosePreset = (station: Any) => {
    if (!station) return;
    act('selectStation', station.id);
  };
  const clearQuery = () => {
    setQuery('');
    setCurseur(0);
  };
  const onSearchInput = (event: React.ChangeEvent<HTMLInputElement>) => {
    setQuery(event.target.value);
    setCurseur(0);
  };
  const onSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      if (!query) return;
      event.preventDefault();
      clearQuery();
      return;
    }
    if (!presets.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setCurseur(
        moveRadioStationCursor(
          cursor,
          event.key === 'ArrowDown' ? 1 : -1,
          presets.length,
        ),
      );
      return;
    }
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      setCurseur(event.key === 'Home' ? 0 : presets.length - 1);
      return;
    }
    if (event.key === 'Enter') {
      const station = presets[cursor] ?? presets[0];
      if (!station) return;
      event.preventDefault();
      choosePreset(station);
    }
  };

  const mots = {
    expandLabel: t('Expand Radio section'),
    collapseLabel: t('Collapse Radio section'),
    expandTitle: t('Expand Radio'),
    collapseTitle: t('Collapse Radio'),
  };
  const classes = [
    radio?.enabled ? 'radio-enabled' : '',
    radio?.uncertain ? 'lifecycle-uncertain' : '',
    sdrConnected === true ? 'sdr-connected' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <PanneauRail
      id="radio-panel"
      tag="section"
      demarreReplie
      classes={classes || undefined}
      aria-label={t('Internet radio and local SDR')}
      titre={t('RADIO')}
      mots={mots}
      glow={false}
      scroll
      pinia={magasin}
      badge={
        <span
          id="radio-layer-state"
          className={
            radio?.layerState.active
              ? 'radio-layer-state active'
              : 'radio-layer-state'
          }
        >
          {radio ? radio.layerState.text : t('OFF')}
        </span>
      }
    >
      <div className="radio-directory-row">
        <BoutonUi
          id="radio-enable-btn"
          className="panel-layer-toggle"
          pressed={radio?.enable.active ?? false}
          pressedClass="active"
          aria-label={radio?.enable.label}
          aria-disabled={radio ? String(radio.enable.busy) : undefined}
          aria-busy={radio ? String(radio.enable.busy) : undefined}
          onClick={() => act('toggleRadio', 'panel')}
        >
          {radio ? radio.enable.text : t('ENABLE')}
        </BoutonUi>
        <label className="radio-filter-label" htmlFor="radio-filter">
          {t('STATION TAG')}
        </label>
        <SelectUi
          className="gev-field"
          id="radio-filter"
          style={
            radio?.filter.color ? { color: radio.filter.color } : undefined
          }
          aria-label={t('Filter stations by station tag')}
          disabled={radio ? radio.filter.disabled : true}
          value={radio ? radio.filter.value : 'all'}
          onChange={(value, event) => {
            // A refused station tag puts the select back on the tag the
            // filter keeps, as the Vue panel's handler does.
            const accepted = act('setRadioFilter', value) ?? value;
            event.currentTarget.value = String(accepted);
          }}
        >
          {!radio?.filter.options ? (
            <option value="all">{t('All', { context: 'radio tag' })}</option>
          ) : (
            (radio.filter.options as Any[]).map((option) => (
              <option
                key={option.id}
                value={option.id}
                data-radio-color={option.color}
                style={{ color: option.color }}
                aria-label={option.label}
              >
                {`● ${option.label}`}
              </option>
            ))
          )}
        </SelectUi>
      </div>
      <div
        id="radio-station-card"
        className="radio-station-card"
        aria-live="polite"
        data-station-state={
          radio
            ? radio.playback.error
              ? 'error'
              : radio.station.empty
                ? 'empty'
                : 'ready'
            : 'idle'
        }
      >
        <strong id="radio-station-name">
          {radio ? radio.station.name : t('NO STATION SELECTED')}
        </strong>
        <span id="radio-station-meta">
          {radio
            ? radio.station.meta
            : t('Enable Radio, then choose a globe marker or use next.')}
        </span>
        <span id="radio-station-protocol" hidden={!radio?.station.protocol}>
          {radio?.station.protocol ?? ''}
        </span>
        <span id="radio-station-tags">{radio?.station.tags ?? ''}</span>
      </div>
      <div className="radio-search-row">
        <label className="radio-search-label" htmlFor="radio-station-search">
          {t('Search')}
        </label>
        <div className="radio-search-field">
          <input
            id="radio-station-search"
            className="gev-field radio-search-input"
            type="search"
            autoComplete="off"
            spellCheck={false}
            role="combobox"
            aria-autocomplete="list"
            aria-controls="radio-preset-list"
            aria-expanded={String(presets.length > 0)}
            aria-activedescendant={activePresetId}
            placeholder={t('Search')}
            aria-label={t('Search')}
            value={query}
            disabled={!presetsReady}
            onChange={onSearchInput}
            onKeyDown={onSearchKeyDown}
          />
          <button
            id="radio-search-clear"
            className="radio-search-clear"
            type="button"
            hidden={!query}
            aria-label={t('Clear')}
            onClick={clearQuery}
          >
            {t('Clear')}
          </button>
        </div>
        <output id="radio-station-count" className="radio-station-count">
          {`${counts.visible} / ${counts.total}`}
        </output>
      </div>
      {presets.length ? (
        <ul
          id="radio-preset-list"
          className="radio-preset-list"
          role="listbox"
          aria-label={t('Tune available internet radio stations')}
        >
          {presets.map((station: Any, index: number) => (
            <li
              id={`radio-preset-${station.id}`}
              key={station.id}
              className={index === cursor ? 'radio-preset is-active' : 'radio-preset'}
              role="option"
              aria-selected={String(index === cursor)}
              onMouseDown={(event) => event.preventDefault()}
              onMouseMove={() => setCurseur(index)}
              onClick={() => choosePreset(station)}
            >
              <span className="radio-preset-name">{station.name}</span>
              <span className="radio-preset-meta">
                {[station.place, station.protocol].filter(Boolean).join(' · ')}
              </span>
            </li>
          ))}
        </ul>
      ) : query ? (
        <p id="radio-preset-empty" className="radio-preset-empty" role="status">
          {t('No station available')}
        </p>
      ) : null}
      <TunerRadio pinia={magasin} />
      <div
        className="radio-transport"
        role="group"
        aria-label={t('Radio playback')}
      >
        <button
          id="radio-prev-btn"
          type="button"
          aria-label={t('Previous filtered station')}
          disabled={radio ? radio.transport.stepDisabled : true}
          onClick={() => act('cycleRadio', -1)}
        >
          {t('PREV')}
        </button>
        <button
          id="radio-play-btn"
          className={radio?.transport.play.active ? 'active' : undefined}
          type="button"
          aria-label={
            radio ? radio.transport.play.label : t('Play selected station')
          }
          disabled={radio ? radio.transport.play.disabled : true}
          onClick={() => act('toggleRadioPlayback')}
        >
          {radio ? radio.transport.play.text : t('PLAY')}
        </button>
        <button
          id="radio-next-btn"
          type="button"
          aria-label={t('Next filtered station')}
          disabled={radio ? radio.transport.stepDisabled : true}
          onClick={() => act('cycleRadio', 1)}
        >
          {t('NEXT')}
        </button>
        <button
          id="radio-stop-btn"
          type="button"
          aria-label={t('Stop radio playback')}
          disabled={radio ? radio.transport.stopDisabled : true}
          onClick={() => act('stopRadio')}
        >
          {t('STOP')}
        </button>
      </div>
      <label className="radio-volume-row" htmlFor="radio-volume">
        <span>{t('VOLUME')}</span>
        <CurseurUi
          id="radio-volume"
          hold
          min={0}
          max={100}
          aria-label={t('Radio volume')}
          disabled={radio?.volume.disabled}
          value={radio ? radio.volume.value : 80}
          onValue={(value) => act('setRadioVolume', value)}
        />
        <output
          id="radio-volume-value"
          className="gev-slider-value"
          htmlFor="radio-volume"
        >
          {radio ? `${radio.volume.value}%` : '80%'}
        </output>
      </label>
      <div
        id="radio-playback-state"
        className={
          radio?.playback.error
            ? 'radio-playback-state error'
            : 'radio-playback-state'
        }
        role="status"
        aria-live="polite"
      >
        {radio ? radio.playback.text : t('Radio off')}
      </div>
      <div className="radio-links">
        <a
          id="radio-station-homepage"
          href={radio ? radio.station.homepage || undefined : '#'}
          target="_blank"
          rel="noopener noreferrer"
          hidden={radio ? !radio.station.homepage : true}
        >
          {t('STATION SITE')}
        </a>
        <a
          href="https://www.radio-browser.info/"
          target="_blank"
          rel="noopener noreferrer"
        >
          {t('DIRECTORY: RADIO BROWSER')}
        </a>
      </div>
      <p className="radio-privacy">
        {t(
          'Audio connects directly to the broadcaster when you press play, choose a station on the globe or ask voice to play. Your IP is visible to that broadcaster.',
        )}
      </p>
      <CarteSdr pinia={magasin} />
    </PanneauRail>
  );
}
