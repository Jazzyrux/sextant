import * as React from 'react';
import { t } from '../../../i18n/index.js';
import { useGlobeActionsStore } from '../../../ui/stores/globeActions.js';
import { applicationPinia } from '../../../ui/vueRuntime.js';
import { BoutonRond } from '../../components/coquille/bouton-rond.tsx';
import { Icone } from '../../components/coquille/icone.tsx';
import { useMagasin } from '../../lib/pont.ts';

/**
 * The top-centre camera and share actions.
 *
 * The buttons call the same store the Vue view called, so the shell that owns
 * the globe answers them exactly as before: clear, share, tilt, north up,
 * reset. The compass reads the published heading and draws its needle.
 */
export function ActionsGlobe() {
  const globe = useMagasin(useGlobeActionsStore(applicationPinia()));
  const tilted = Boolean(globe.camera?.tilted);
  const heading = globe.camera?.heading;
  const clearBusy = globe.clearBusy;
  const resetBusy = globe.resetBusy;
  const act = (name: string) => globe.act(name);

  return (
    <nav
      id="top-center-actions"
      className="gev-globe-actions"
      aria-label={t('Globe actions')}
    >
      <BoutonRond
        id="clear-selected-layers"
        label={
          clearBusy
            ? t('Clearing selected data layers')
            : t('Clear selected data layers')
        }
        title={t('Turn off all selected data layers')}
        busy={clearBusy}
        onClick={() => act('clear')}
      >
        <Icone nom="layers_clear" />
      </BoutonRond>
      <BoutonRond
        id="share-btn"
        label={t('Copy share link')}
        onClick={() => act('share')}
      >
        <span className="share-icon" aria-hidden="true">
          &#x1F517;
        </span>
      </BoutonRond>
      <BoutonRond
        id="tilt-map-view"
        label={
          tilted
            ? t('Return map to straight-down view')
            : t('Tilt map to oblique view')
        }
        title={t('Toggle straight-down and tilted map views')}
        pressed={tilted}
        onClick={() => act('tilt')}
      >
        <Icone nom="view_in_ar" />
      </BoutonRond>
      <BoutonRond
        id="north-up-view"
        label={
          heading == null
            ? t('Reset map to north up')
            : t('Reset map to north up. Current heading {heading} degrees', {
                heading,
              })
        }
        title={t('Reset map bearing to north')}
        data-north-up={heading == null ? undefined : String(heading === 0)}
        style={
          heading == null
            ? undefined
            : ({ '--camera-heading': `${heading}deg` } as React.CSSProperties)
        }
        onClick={() => act('northUp')}
      >
        <span className="camera-compass-n" aria-hidden="true">
          N
        </span>
        <Icone nom="navigation" className="camera-compass-needle material-symbols-outlined" />
      </BoutonRond>
      <BoutonRond
        id="reset-globe-view"
        label={
          resetBusy ? t('Resetting to full globe view') : t('Reset to full globe view')
        }
        title={t('Reset camera and return to full globe view')}
        onClick={() => act('reset')}
      >
        <Icone nom="public" />
      </BoutonRond>
    </nav>
  );
}
