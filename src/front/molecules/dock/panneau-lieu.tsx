import * as React from 'react';
import { t } from '../../../i18n/index.js';
import { classesPanneau, motsTiroir, type EtatPanneau } from '../../lib/panneaux.ts';
import { BoutonEpingle } from './bouton-epingle.tsx';
import { BoutonUi } from '../bouton-ui.tsx';

type Any = Record<string, any>;

/**
 * The location tray: city pills, landmark pills and the search field.
 *
 * The pills call the location controls the store publishes. The search field
 * keeps its own listeners (`shellElements.js` holds the element, `mobileShell`
 * focuses it), so it stays one element across renders and never takes a
 * `value`: its owner writes the text.
 */
export function PanneauLieu({
  etat,
  panneaux,
  lieu,
  onChooseCity,
  onChoosePoi,
  onToggleSearch,
  onToggleTray,
  onPin,
}: {
  etat: EtatPanneau;
  panneaux: Record<string, EtatPanneau>;
  lieu: Any | null;
  onChooseCity: (id: string) => void;
  onChoosePoi: (index: number) => void;
  onToggleSearch: () => void;
  onToggleTray: () => void;
  onPin: (panelId: string) => void;
}) {
  const legends = motsTiroir(
    panneaux,
    'location-bar',
    t('LOCATION'),
    t('Expand LOCATION'),
  );
  const searchClass =
    [
      lieu?.searchExpanded ? 'expanded' : '',
      lieu?.searching ? 'searching' : '',
    ]
      .filter(Boolean)
      .join(' ') || undefined;
  return (
    <div
      id="location-bar"
      className={classesPanneau(
        'panel-collapsible gev-dock-location',
        etat,
      )}
    >
      <div className="panel-glow"></div>
      <div className="location-inner">
        <div className="location-toolbar">
          <button
            id="location-bar-toggle"
            className="dock-tray-toggle"
            type="button"
            data-dock-toggle-target="location-bar"
            aria-controls="location-bar-popover"
            aria-expanded={String(panneaux['location-bar']?.collapsed === false)}
            aria-label={legends}
            title={legends}
          >
            <span className="location-toolbar-label">
              <span
                className="dock-label-icon dock-label-icon-location"
                aria-hidden="true"
              ></span>
              {t('LOCATION')}
            </span>
          </button>
          <button
            className="panel-collapse-btn"
            data-collapse-target="location-bar"
            title={t('Collapse panel')}
            onClick={onToggleTray}
          >
            +
          </button>
        </div>
        <div id="location-mini-status" className="location-mini-status" aria-live="polite">
          <div id="location-mini-city" className="location-mini-city">
            {lieu ? lieu.status.city : t('📍 Location: --')}
          </div>
          <div id="location-mini-poi" className="location-mini-poi">
            {lieu ? lieu.status.poi : t('Landmark: --')}
          </div>
        </div>
        <div id="location-bar-popover" className="dock-popover-content">
          <BoutonEpingle
            panelId="location-bar"
            label={t('Pin location tray')}
            title={t('Keep location tray open')}
            pressed={Boolean(panneaux['location-bar']?.pinned)}
            onPin={onPin}
          />
          <div
            id="poi-row"
            className={
              lieu?.poisExpanded
                ? 'poi-row-container expanded'
                : 'poi-row-container'
            }
          >
            {(lieu?.pois as Any[] | undefined)?.map((poi) => (
              <BoutonUi
                key={`${lieu?.poiCity}:${poi.index}`}
                className="poi-pill"
                pressed={Boolean(poi.active)}
                pressedClass="active"
                data-poi-index={poi.index}
                onClick={() => onChoosePoi(poi.index)}
              >
                <span className="poi-pill-key">{poi.key}</span>
                <span className="poi-pill-name">{poi.name}</span>
              </BoutonUi>
            ))}
          </div>
          <div
            className={
              lieu?.poisExpanded
                ? 'location-bar-divider visible'
                : 'location-bar-divider'
            }
            id="location-bar-divider"
          ></div>
          <div className="location-city-row">
            <div id="location-pills" className="location-pills">
              {(lieu?.cities as Any[] | undefined)?.map((city) => (
                <BoutonUi
                  key={city.id}
                  className="location-pill"
                  pressed={Boolean(city.active)}
                  pressedClass="active"
                  data-location-id={city.id}
                  onClick={() => onChooseCity(city.id)}
                >
                  {city.label}
                </BoutonUi>
              ))}
            </div>
            <div className="location-search-wrap">
              <button
                id="search-toggle"
                className="search-toggle-btn"
                title={t('Search any location')}
                onClick={onToggleSearch}
              >
                <span>&#x1F50E;</span>
              </button>
              <input
                type="text"
                id="location-search"
                className={searchClass}
                placeholder={t('Search any location...')}
                autoComplete="off"
                spellCheck={false}
                aria-label={t('Search location by name or coordinates')}
                aria-invalid={lieu?.searchError ? 'true' : undefined}
                aria-describedby={
                  lieu?.searchError ? 'location-search-error' : undefined
                }
              />
            </div>
          </div>
          <p id="location-search-error" className="location-search-error" role="alert">
            {lieu?.searchError}
          </p>
        </div>
      </div>
    </div>
  );
}
