import * as Cesium from 'cesium';
import { msg } from '../../i18n/marker.js';
import {
  AU_LAYER_PANEL_GROUP,
  AU_LAYER_PANEL_ORDER,
  AU_LAYER_SPECS,
  AU_MEASURED_AT_MS,
  auCadenceLabel,
  auLayerPoint,
  auRowInfo,
} from './policy.js';
import { auRecordFor } from './records.js';
export * from './policy.js';
export * from './records.js';

const COLOR = Cesium.Color.fromCssColorString('#3b82f6');
const LABEL_GAP_PX = 14;

/**
 * Australie — quatre couches, une par donnée localisable des sources citables.
 *
 * Aucune source australienne retenue ne publie de coordonnée : chaque point est
 * dérivé de la forme du pays (Natural Earth) et la fiche écrit la règle, la
 * cadence réelle et les limites. La couche ne lit pas le réseau : les volumes
 * et les dates affichés sont ceux du re-test du 2026-12-09, jamais une promesse
 * de flux.
 *
 * @param {{overlayHost: object}} options
 */
export function createAustraliaLayers({ overlayHost } = {}) {
  if (!overlayHost)
    throw new TypeError('Les couches Australie exigent un hôte d’overlay');
  return AU_LAYER_SPECS.map((spec) => createAuLayer(spec, { overlayHost }));
}

function createAuLayer(spec, { overlayHost }) {
  const fiche = auRecordFor(spec.id);
  const point = auLayerPoint(spec);
  const overlayId = spec.id;
  let viewer = null;
  let collection = null;
  let enabled = false;

  function render() {
    if (!collection) return;
    collection.removeAll();
    collection.add({
      position: Cesium.Cartesian3.fromDegrees(point.lon, point.lat),
      pixelSize: 13,
      color: COLOR.withAlpha(0.9),
      outlineColor: Cesium.Color.WHITE.withAlpha(0.9),
      outlineWidth: 2,
      disableDepthTestDistance: 2500,
      id: fiche,
    });
  }

  function renderOverlay() {
    if (!enabled) return;
    overlayHost.setEntries(
      overlayId,
      [
        {
          id: `${overlayId}:label`,
          position: Cesium.Cartesian3.fromDegrees(point.lon, point.lat),
          variant: 'label',
          title: [spec.name, auCadenceLabel(spec.cadence), msg('point dérivé')].join(
            ' · ',
          ),
          accent: '#3b82f6',
          priority: 30,
          collisionGroup: 'ambient-label',
          paintLane: 'ambient-label',
          interactive: false,
          edgeFade: 'keyhole',
          horizonCull: true,
          terrainOcclusion: false,
          gapPx: LABEL_GAP_PX,
          verticalOnly: true,
          placement: 'above',
        },
      ],
      { cohortLimit: 1, collisionCapacity: 1, moving: false },
    );
  }

  return {
    id: spec.id,
    name: spec.name,
    icon: spec.icon,
    panelGroup: AU_LAYER_PANEL_GROUP,
    panelGroupOrder: AU_LAYER_PANEL_ORDER,
    // Verbatim : c'est la notice d'attribution, pas un nom de catalogue.
    source: spec.attribution,
    updateInterval: 0,

    getSourceAvailability() {
      return { available: true, source: spec.id, reason: null };
    },

    init(nextViewer) {
      viewer = nextViewer;
      collection = new Cesium.PointPrimitiveCollection();
      collection.show = false;
      viewer.scene.primitives.add(collection);
      overlayHost.setVisible(overlayId, false);
    },

    enable() {
      enabled = true;
      if (collection) collection.show = true;
      render();
      overlayHost.setVisible(overlayId, true);
      renderOverlay();
      return true;
    },

    disable() {
      enabled = false;
      if (collection) {
        collection.show = false;
        collection.removeAll();
      }
      overlayHost.clearSource(overlayId);
      overlayHost.setVisible(overlayId, false);
      return true;
    },

    /** Aucune lecture réseau : la mesure est datée dans la fiche. */
    async update() {
      return true;
    },

    destroy() {
      enabled = false;
      overlayHost.clearSource(overlayId);
      overlayHost.setVisible(overlayId, false);
      if (collection && viewer) {
        try {
          viewer.scene.primitives.remove(collection);
        } catch {
          // La scène peut déjà être détruite avec la page.
        }
      }
      collection = null;
      viewer = null;
    },

    /** Le point réellement dessiné : un point dérivé, jamais rien d'autre. */
    getPoints() {
      return enabled ? [{ ...point, id: overlayId }] : [];
    },

    getFiche() {
      return { ...fiche };
    },

    getStats() {
      return {
        count: enabled ? 1 : 0,
        // Rien n'est dessiné quand la couche est éteinte : le libellé suit.
        countLabel: enabled
          ? [
              msg('1 point dérivé'),
              auCadenceLabel(spec.cadence),
              point.derivation,
            ].join(' · ')
          : '',
        source: spec.attribution,
        sourceVerbatim: true,
        cadence: auCadenceLabel(spec.cadence),
        lastPublication: spec.lastPublication,
        issue: spec.issue || null,
        derived: true,
        statusMessage: null,
        error: null,
        // La mesure date du re-test : la ligne ne dit jamais « jamais ».
        lastUpdate: AU_MEASURED_AT_MS,
      };
    },

    /** La fiche lisible dans la ligne du panneau : limites comprises. */
    getRowControls() {
      return {
        info: auRowInfo(spec),
        infoTitle: spec.attribution,
      };
    },

    hasRowControls() {
      return true;
    },

    getAnalystRecords(maxCount = 500) {
      if (!enabled) return [];
      return [fiche].slice(0, maxCount).map((record) => ({ ...record }));
    },
  };
}
