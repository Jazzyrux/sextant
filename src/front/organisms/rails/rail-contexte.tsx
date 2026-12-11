import * as React from 'react';
import { t } from '../../../i18n/index.js';
import { useBhoteKoshiPanelStore } from '../../../ui/stores/bhoteKoshiPanel.js';
import { useSceneStore } from '../../../ui/stores/scenes.js';
import { applicationPinia } from '../../../ui/vueRuntime.js';
import { useMagasin } from '../../lib/pont.ts';
import { PanneauRail } from '../../molecules/rail/panneau-rail.tsx';
import { PanneauBhoteKoshi } from './panneaux/bhote-koshi.tsx';
import { PanneauContexte } from './panneaux/context-panneau.tsx';

type Any = Record<string, any>;

/**
 * The right rail: the four panel slots the icon rail lists, the Context panel
 * with its two modes, the Bhote Koshi event panel, and the scene runtime chip.
 *
 * The weather, news and recent-imagery bodies are filled by their owners; the
 * rail only draws their panels, exactly as the Vue view did.
 */
export function RailContexte({ pinia }: { pinia?: unknown }) {
  const magasin = (pinia ??
    applicationPinia()) as ReturnType<typeof applicationPinia>;
  const bhote = useMagasin(useBhoteKoshiPanelStore(magasin));
  const sceneStore = useMagasin(useSceneStore(magasin));
  const runtime = (sceneStore.scenes as Any | null)?.runtime ?? '';

  return (
    <>
      <aside
        id="right-context-rail"
        className={`ui-scroll gev-context-rail${
          bhote.panel ? ' bhote-event-active' : ''
        }`}
      >
        <PanneauRail
          id="weather-panel"
          titre={t('WEATHER')}
          cache
          sideways
          railScroller
          pinia={magasin}
          badge={
            <span
              id="weather-panel-count"
              aria-label={t('Active weather products')}
            >
              0
            </span>
          }
        >
          <div
            id="weather-panel-body"
            className="ui-scroll"
            data-rail-scroller=""
          ></div>
        </PanneauRail>
        <PanneauRail
          id="news-panel"
          titre={t('NEWS')}
          cache
          sideways
          railScroller
          pinia={magasin}
          badge={
            <span id="news-panel-count" aria-label={t('News items in the feed')}>
              0
            </span>
          }
        >
          <div
            id="news-panel-body"
            className="ui-scroll"
            data-rail-scroller=""
          ></div>
        </PanneauRail>
        <PanneauRail
          id="recent-imagery-panel"
          titre={t('RECENT IMAGERY')}
          cache
          sideways
          railScroller
          pinia={magasin}
          badge={
            <span
              id="recent-imagery-panel-count"
              aria-label={t('Imagery days in the box')}
            ></span>
          }
        >
          <div
            id="recent-imagery-panel-body"
            className="ui-scroll"
            data-rail-scroller=""
          ></div>
        </PanneauRail>
        <PanneauContexte pinia={magasin} />
        <PanneauBhoteKoshi pinia={magasin} />
      </aside>
      <div id="scene-runtime" className={runtime ? 'active' : undefined}>
        {runtime}
      </div>
    </>
  );
}
