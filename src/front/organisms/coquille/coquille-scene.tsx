import { useDisplayStore } from '../../../ui/stores/display.js';
import { useLocationStore } from '../../../ui/stores/location.js';
import { useRecordingStore } from '../../../ui/stores/recording.js';
import { useStatusStore } from '../../../ui/stores/status.js';
import { applicationPinia } from '../../../ui/vueRuntime.js';
import { useMagasin } from '../../lib/pont.ts';
import { BarreTitre } from '../../molecules/coquille/barre-titre.tsx';
import { IndicateurStyle } from '../../molecules/coquille/indicateur-style.tsx';
import { ActionsGlobe } from '../../molecules/coquille/actions-globe.tsx';
import { StatutChargement } from '../../molecules/coquille/statut-chargement.tsx';
import { PuceSync } from '../../molecules/coquille/puce-sync.tsx';
import { Toast } from '../../molecules/coquille/toast.tsx';
import { PastilleOrbite } from '../../molecules/coquille/pastille-orbite.tsx';
import { CadreEnregistrement } from '../../molecules/coquille/cadre-enregistrement.tsx';
import { RechercheCouches } from '../recherche/recherche-couches.tsx';
import { useIndexRecherche } from '../../hooks/useIndexRecherche.ts';

/**
 * The scene chrome, in React.
 *
 * It reads the same stores the Vue views read, so every owner keeps
 * publishing where it always did. The globe container, its overlay canvases
 * and the nine scene surfaces stay in `SceneChromeView.vue`: this island only
 * draws the chrome around them.
 */
export function CoquilleScene({ pinia }: { pinia?: unknown }) {
  // The page's Pinia, handed over by the Vue view that mounts the island: a
  // test mounts the view with its own instance, and the island must read the
  // same stores the owners publish to.
  const magasin = (pinia ?? applicationPinia()) as ReturnType<typeof applicationPinia>;
  const display = useMagasin(useDisplayStore(magasin));
  const status = useMagasin(useStatusStore(magasin));
  const recording = useMagasin(useRecordingStore(magasin));
  const location = useMagasin(useLocationStore(magasin));
  // One index for the page: the search field receives it already read.
  const { index } = useIndexRecherche();

  return (
    <>
      <BarreTitre fps={status.fps} />
      <IndicateurStyle style={display.style} />
      <ActionsGlobe />
      {/* The three status chips are one stack: each sits under the one above
          it, whatever its height, so a translated label that wraps never
          paints over its neighbour. See #status-chips in status.css. */}
      <div id="status-chips">
        <StatutChargement loading={status.loading} />
        <PuceSync
          id="traffic-sync-chip"
          labelId="traffic-sync-label"
          progressId="traffic-sync-progress"
          visible={Boolean(status.traffic?.visible)}
          label={status.traffic ? status.traffic.label : 'syncing road network'}
          immediate={Boolean(status.traffic?.immediate)}
          stopped={Boolean(status.traffic?.stopped)}
          progress={status.traffic ? status.traffic.progress : '0%'}
        />
        <PuceSync
          id="cctv-sync-chip"
          labelId="cctv-sync-label"
          progressId="cctv-sync-progress"
          visible={Boolean(status.cctv?.visible)}
          label={status.cctv ? status.cctv.label : 'loading frames'}
          immediate={Boolean(status.cctv?.immediate)}
          stopped={Boolean(status.cctv?.stopped)}
          progress={status.cctv ? status.cctv.progress : '0/0'}
        />
      </div>
      <Toast toast={status.toast} />
      <CadreEnregistrement safeFrame={recording.safeFrame} />
      <PastilleOrbite orbit={location.view?.orbit} />
      <RechercheCouches index={index} />
    </>
  );
}
