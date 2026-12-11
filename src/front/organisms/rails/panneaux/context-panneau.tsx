import * as React from 'react';
import { t } from '../../../../i18n/index.js';
import { cockpitEntryFace } from '../../../../ui/cockpitPresentation.js';
import { useCockpitStore } from '../../../../ui/stores/cockpit.js';
import { useContextStore } from '../../../../ui/stores/context.js';
import { applicationPinia } from '../../../../ui/vueRuntime.js';
import { useMagasin } from '../../../lib/pont.ts';
import { BoutonUi } from '../../../molecules/bouton-ui.tsx';
import { PanneauRail } from '../../../molecules/rail/panneau-rail.tsx';
import { PanneauAwareness } from './awareness.tsx';
import { DetailMissions } from './mission-detail.tsx';
import { RosterMissions } from './mission-roster.tsx';
import { PanneauRadio } from './radio.tsx';

type Any = Record<string, any>;

/**
 * The Context panel: the Contacts / Space Missions switch, the nearby-sites
 * search, the two mode views, the Radio panel nested in it.
 *
 * The switch's buttons and the nearby-sites search carry no handler here:
 * ContextControls binds them by id once the rail is mounted, as it did on the
 * Vue markup.
 */
export function PanneauContexte({ pinia }: { pinia?: unknown }) {
  const magasin = (pinia ??
    applicationPinia()) as ReturnType<typeof applicationPinia>;
  const context = useMagasin(useContextStore(magasin));
  const cockpitStore = useMagasin(useCockpitStore(magasin));
  const ctx = context.view as Any | null;
  const cockpit = cockpitStore.presence as Any | null;
  const entry = cockpitEntryFace(cockpit?.entryKind);

  return (
    <PanneauRail
      id="global-context-panel"
      titre={t('CONTEXT')}
      classes={ctx?.enabled ? 'context-enabled' : undefined}
      demarreReplie
      sideways
      scroll
      railScroller
      data-context-mode={ctx ? (ctx.mode ?? 'none') : undefined}
      pinia={magasin}
    >
      <div className="cyber-panel-body ui-scroll" data-rail-scroller="">
        <div
          className="global-context-modes"
          role="tablist"
          aria-label={t('Context mode')}
        >
          <button
            id="global-context-flights-btn"
            className={
              ctx?.flightsActive
                ? 'context-mode-button active'
                : 'context-mode-button'
            }
            type="button"
            role="tab"
            tabIndex={0}
            aria-selected={String(ctx?.flightsActive ?? false)}
            aria-disabled={ctx ? String(ctx.busy) : undefined}
            aria-busy={ctx ? String(ctx.busy) : undefined}
            aria-controls="context-flights-view"
            aria-label={t('CONTACTS')}
            title={t(
              'Cycles the nearest contacts of whatever type you select — planes, vessels, installations. Satellites track independently.',
            )}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              radar
            </span>
            <span>{t('CONTACTS')}</span>
          </button>
          <button
            id="global-context-missions-btn"
            className={
              ctx?.missionsActive
                ? 'context-mode-button active'
                : 'context-mode-button'
            }
            type="button"
            role="tab"
            tabIndex={0}
            aria-selected={String(ctx?.missionsActive ?? false)}
            aria-disabled={ctx ? String(ctx.busy) : undefined}
            aria-busy={ctx ? String(ctx.busy) : undefined}
            aria-controls="context-missions-view"
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              rocket_launch
            </span>
            <span>{t('SPACE MISSIONS')}</span>
          </button>
        </div>
        <div
          id="context-mode-standby"
          className="context-mode-standby"
          hidden={Boolean(ctx?.enabled) || undefined}
        >
          <strong>{t('SELECT CONTEXT')}</strong>
          <span>
            {t('CONTACTS — nearest planes · vessels · sites')}
            <br />
            {t('SPACE MISSIONS — launches & orbital assets')}
          </span>
        </div>
        <section
          id="context-flights-view"
          className="context-mode-view"
          role="tabpanel"
          aria-labelledby="global-context-flights-btn"
          hidden={!ctx?.flightsActive || undefined}
        >
          <div
            className="global-context-actions"
            aria-label={t('Contact Context actions')}
          >
            <button
              id="cockpit-entry"
              type="button"
              hidden={!cockpit?.entryAvailable || undefined}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                {entry?.icon}
              </span>
              <span>{entry?.label}</span>
            </button>
            <button
              id="cockpit-demo"
              className="panel-layer-toggle"
              type="button"
              hidden={!cockpit?.demoOffered || undefined}
              title={t('Fly a demo contact when no live aircraft is tracked')}
            >
              {t('DEMO FLIGHT')}
            </button>
            <button
              id="installations-search-btn"
              className="panel-layer-toggle"
              type="button"
              aria-disabled={ctx ? String(ctx.installationsBusy) : undefined}
              aria-busy={ctx ? String(ctx.installationsBusy) : undefined}
            >
              {t('SEARCH NEARBY SITES')}
            </button>
            <BoutonUi
              id="tr3b-toggle"
              className="tr3b-toggle"
              pressed={Boolean(cockpit?.tr3b?.converted)}
              hidden={!cockpit?.tr3b || undefined}
              label={t('Reclassify tracked contact as TR-3B')}
              title={
                cockpit?.tr3b?.converted
                  ? t('Restore real aircraft')
                  : t('Reclassify as TR-3B')
              }
            >
              🛸
            </BoutonUi>
          </div>
          <PanneauAwareness pinia={magasin} />
        </section>
        <section
          id="context-missions-view"
          className="context-mode-view"
          role="tabpanel"
          aria-labelledby="global-context-missions-btn"
          hidden={!ctx?.missionsActive || undefined}
        >
          <div id="space-mission-panel-host">
            <RosterMissions pinia={magasin} />
            <DetailMissions pinia={magasin} />
          </div>
        </section>
        <PanneauRadio pinia={magasin} />
      </div>
    </PanneauRail>
  );
}
