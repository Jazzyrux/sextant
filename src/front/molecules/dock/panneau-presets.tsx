import * as React from 'react';
import { t } from '../../../i18n/index.js';
import { classesPanneau, motsTiroir, type EtatPanneau } from '../../lib/panneaux.ts';
import { BoutonEpingle } from './bouton-epingle.tsx';
import { BoutonStyle } from './bouton-style.tsx';
import { BoutonUi } from '../bouton-ui.tsx';

type Any = Record<string, any>;

const STYLES: Array<{ id: string; icon: string; label: string; key: string; title: string }> = [
  {
    id: 'normal',
    icon: '◯',
    label: 'Normal',
    key: '1',
    title: 'Show the globe without a visual filter.',
  },
  {
    id: 'retro',
    icon: '▦',
    label: 'CRT',
    key: '2',
    title:
      'Emulate a green phosphor CRT with scanlines and screen curvature.',
  },
  {
    id: 'surveillance',
    icon: '🌙',
    label: 'NVG',
    key: '3',
    title:
      'Simulate night-vision goggles with green intensification and a tube vignette.',
  },
  {
    id: 'thermal',
    icon: '🌡️',
    label: 'FLIR',
    key: '4',
    title:
      'Simulate FLIR-style thermal contrast. Turn up Ironbow for color.',
  },
  {
    id: 'anime',
    icon: '✦',
    label: 'Anime',
    key: '5',
    title: 'Apply bright cel-shaded color and illustrated outlines.',
  },
  {
    id: 'noir',
    icon: '◐',
    label: 'Noir',
    key: '6',
    title: 'Apply high-contrast monochrome film-noir grading.',
  },
];

/**
 * The visual presets tray: six styles, the map source chips and the mini
 * status line. The buttons call the Display controls' owner, as the Vue view
 * did; the toggle and the pins stay with the tray chrome.
 */
export function PanneauPresets({
  etat,
  panneaux,
  style,
  mapSource,
  onSetStyle,
  onSelectChip,
  onPin,
}: {
  etat: EtatPanneau;
  panneaux: Record<string, EtatPanneau>;
  style: Any | null;
  mapSource: Any | null;
  onSetStyle: (name: string) => void;
  onSelectChip: (chip: Any) => void;
  onPin: (panelId: string) => void;
}) {
  const expanded = panneaux['control-panel']?.collapsed === false;
  return (
    <div
      id="control-panel"
      className={classesPanneau(
        'panel-collapsible gev-dock-panel',
        etat,
      )}
    >
      <div className="panel-glow"></div>
      <div className="panel-inner">
        <button
          id="control-panel-toggle"
          className="panel-header dock-tray-toggle"
          type="button"
          data-dock-toggle-target="control-panel"
          aria-expanded={String(expanded)}
          aria-controls="control-panel-popover"
          aria-label={motsTiroir(
            panneaux,
            'control-panel',
            t('VISUAL PRESETS'),
            t('Expand Visual Presets'),
          )}
          title={motsTiroir(
            panneaux,
            'control-panel',
            t('VISUAL PRESETS'),
            '',
          )}
        >
          <span className="panel-title">
            <span
              className="dock-label-icon dock-label-icon-presets"
              aria-hidden="true"
            ></span>
            {t('VISUAL PRESETS')}
          </span>
          <span className="panel-divider"></span>
        </button>
        <div id="control-panel-popover" className="dock-popover-content">
          <BoutonEpingle
            panelId="control-panel"
            label={t('Pin visual presets')}
            title={t('Keep visual presets open')}
            pressed={Boolean(panneaux['control-panel']?.pinned)}
            onPin={onPin}
          />
          <div id="style-buttons" className="button-grid">
            {STYLES.map((item) => (
              <BoutonStyle
                key={item.id}
                id={item.id}
                icon={item.icon}
                label={t(item.label)}
                keyName={item.key}
                title={t(item.title)}
                active={style ? style.name === item.id : item.id === 'normal'}
                onPick={() => onSetStyle(item.id)}
              />
            ))}
          </div>
          <section className="map-source-section" aria-labelledby="map-source-label">
            <div className="map-source-heading">
              <span id="map-source-label">{t('MAP SOURCE')}</span>
              <span
                id="map-stack-status"
                className={
                  mapSource?.status.warn
                    ? 'pp-stack-status warn'
                    : 'pp-stack-status'
                }
                aria-live="polite"
              >
                {mapSource ? mapSource.status.text : '3D'}
              </span>
            </div>
            <div
              id="map-stack-chips"
              className="map-stack-chip-row"
              role="group"
              aria-label={t('Map source')}
            >
              {(mapSource?.chips as Any[] | undefined)?.map((chip) => (
                <BoutonUi
                  key={chip.id}
                  className={
                    chip.available ? 'map-stack-chip' : 'map-stack-chip unavailable'
                  }
                  pressed={Boolean(chip.active)}
                  pressedClass="active"
                  data-stack-id={chip.id}
                  title={chip.title}
                  aria-disabled={String(!chip.available)}
                  aria-label={chip.ariaLabel}
                  onClick={() => onSelectChip(chip)}
                >
                  <span className="map-stack-chip-label">{chip.label}</span>
                  {chip.requirement ? (
                    <span className="map-stack-chip-req">{chip.requirement}</span>
                  ) : null}
                </BoutonUi>
              ))}
            </div>
          </section>
        </div>
        <div id="style-mini-status" className="panel-mini-status" aria-live="polite">
          <span className="panel-mini-label">{t('Style')}</span>
          <span id="style-mini-value" className="panel-mini-value">
            {style ? style.label : t('NORMAL')}
          </span>
        </div>
      </div>
    </div>
  );
}
