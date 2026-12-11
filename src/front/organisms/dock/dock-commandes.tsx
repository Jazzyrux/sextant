import * as React from 'react';
import { t } from '../../../i18n/index.js';
import { useDisplayStore } from '../../../ui/stores/display.js';
import { useLocationStore } from '../../../ui/stores/location.js';
import { usePanelChromeStore } from '../../../ui/stores/panelChrome.js';
import { usePointerReticleStore } from '../../../ui/stores/pointerReticle.js';
import { useVoiceStore } from '../../../ui/stores/voice.js';
import { applicationPinia } from '../../../ui/vueRuntime.js';
import { useMagasin } from '../../lib/pont.ts';
import { BarreOngletsTelephone } from '../../molecules/dock/barre-onglets-telephone.tsx';
import { PanneauLieu } from '../../molecules/dock/panneau-lieu.tsx';
import { PanneauPresets } from '../../molecules/dock/panneau-presets.tsx';
import { Reticules } from '../../molecules/dock/reticules.tsx';
import { ControleVoix } from './controle-voix.tsx';

type Any = Record<string, any>;

/**
 * The bottom command dock: locations, voice, visual presets, the phone tab
 * bar, and the voice pointer reticles.
 *
 * Every control still calls the store that owns it — the Display controls for
 * a style, the map source controls for a chip, the location controls for a
 * pill, the voice presenter for a voice action — so the shell answers exactly
 * as it did from the Vue view. The order of the three trays follows the voice
 * session, as before: the voice control takes the middle seat the first time
 * it appears and keeps it.
 */
export function DockCommandes({ pinia }: { pinia?: unknown }) {
  // The page's Pinia, handed over by the Vue view that mounts the island: a
  // test mounts the view with its own instance, and the island must read the
  // same stores the owners publish to.
  const magasin = (pinia ?? applicationPinia()) as ReturnType<typeof applicationPinia>;
  const display = useMagasin(useDisplayStore(magasin));
  const lieu = useMagasin(useLocationStore(magasin));
  const chrome = useMagasin(usePanelChromeStore(magasin));
  const voix = useMagasin(useVoiceStore(magasin));
  const reticles = useMagasin(usePointerReticleStore(magasin));

  const vue = (voix.view as Any | null) ?? null;
  // Once voice has taken its place, the location bar stays first.
  const [voixVue, setVoixVue] = React.useState(false);
  if (vue && !voixVue) setVoixVue(true);
  const ordre = vue
    ? ['location', 'voice', 'control']
    : voixVue
      ? ['location', 'control']
      : ['control', 'location'];

  const panneaux = chrome.panels as Record<string, Any>;
  const emettre = (nom: string, ...args: Any[]) =>
    (voix.controls as Any | null)?.emit(nom, ...args);

  /** A pin's click: the button stops it, so it never opens the tray. */
  const pin = (panelId: string) => chrome.act('pin', panelId);
  const setStyle = (name: string) => display.act('setStyle', name);
  const selectChip = (chip: Any) => {
    if (!chip.available) return;
    const mapSourceControls = (display as Any).mapSourceControls;
    void mapSourceControls?.select(chip.id).catch(() => {});
  };

  return (
    <div
      id="command-dock"
      className="ui-scroll gev-command-dock dock-rows"
      aria-label={t('Navigation, voice, and visual preset controls')}
    >
      {ordre.map((slot) => {
        if (slot === 'control')
          return (
            <PanneauPresets
              key="control"
              etat={panneaux['control-panel']}
              panneaux={panneaux}
              style={display.style as Any | null}
              mapSource={display.mapSource as Any | null}
              onSetStyle={setStyle}
              onSelectChip={selectChip}
              onPin={pin}
            />
          );
        if (slot === 'voice')
          return (
            <ControleVoix
              key={vue?.id}
              view={vue}
              pinia={magasin}
              emit={emettre}
              onDismissError={() => (voix.controls as Any | null)?.dismissError()}
            />
          );
        return (
          <PanneauLieu
            key="location"
            etat={panneaux['location-bar']}
            panneaux={panneaux}
            lieu={lieu.view as Any | null}
            onChooseCity={(id) => (lieu.controls as Any | null)?.chooseCity(id)}
            onChoosePoi={(index) =>
              (lieu.controls as Any | null)?.choosePoi(index)
            }
            onToggleSearch={() => (lieu.controls as Any | null)?.toggleSearch()}
            onToggleTray={() => chrome.act('toggle', 'location-bar')}
            onPin={pin}
          />
        );
      })}
      <BarreOngletsTelephone pinia={magasin} />
      <Reticules reticles={reticles.reticles as Any[]} />
    </div>
  );
}
