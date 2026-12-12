import * as Cesium from 'cesium';
import { msg } from '../../i18n/marker.js';
import { readWorldEntry } from '../../worldFeeds/readSource.js';
import { worldEntry } from '../../worldFeeds/registry.mjs';
import {
  AU_LAYER_PANEL_GROUP,
  AU_LAYER_PANEL_ORDER,
  AU_LAYER_SPECS,
  AU_MEASURED_AT_MS,
  auCadenceLabel,
  auLayerPoint,
  auRowInfo,
} from './policy.js';
import {
  AU_GEO_PANEL_GROUP,
  AU_GEO_PANEL_ORDER,
  AU_GEO_SPECS,
  AU_PORTS_PARENT_LAYER,
  auGeoLayerCadence,
  auGeographyFiche,
  auGeographyRowInfo,
  auPackFacts,
  australiaPolygons,
  loadAuPack,
  selectAustralianPorts,
} from './geography.js';
import { auRecordFor } from './records.js';
export * from './policy.js';
export * from './records.js';
export * from './geography.js';

const COLOR = Cesium.Color.fromCssColorString('#3b82f6');
const LABEL_GAP_PX = 14;

/** Couleur de chaque couche de géographie, stable et lisible sur le globe. */
const GEO_COLORS = Object.freeze({
  'au-states': '#f59e0b',
  'au-cities': '#38bdf8',
  'au-mines': '#a855f7',
  'au-ports': '#22c55e',
});

const GEO_COLUMN = Object.freeze({
  'au-states': 'unit',
  'au-cities': 'city',
  'au-mines': 'mine',
  'au-ports': 'port',
});

/**
 * Australie — huit couches : la géographie réelle (États, villes, mines,
 * ports) et les quatre couches du registre (ASIC, ABN, gazette).
 *
 * Les quatre premières dessinent le pays : aires des États, points des villes,
 * mines et ports. Les quatre dernières portent la mesure datée du 2026-12-09.
 * Aucune ne lit le réseau, sauf la sélection des ports qui relit la couche
 * « Ports mondiaux » à la demande.
 *
 * @param {{overlayHost: object, loadPack?: Function, readPorts?: Function}} options
 */
export function createAustraliaLayers({
  overlayHost,
  loadPack,
  readPorts = () => readWorldEntry('world-ports'),
} = {}) {
  if (!overlayHost)
    throw new TypeError('Les couches Australie exigent un hôte d’overlay');
  return [
    ...AU_GEO_SPECS.map((spec) =>
      createAuGeoLayer(spec, { overlayHost, loadPack, readPorts }),
    ),
    ...AU_LAYER_SPECS.map((spec) => createAuLayer(spec, { overlayHost })),
  ];
}

function formatPopulation(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return null;
  return number.toLocaleString('fr-FR');
}

/** Charge et normalise les objets d'une couche de géographie. */
async function loadGeoObjects(spec, { loadPack }) {
  if (spec.kind === 'ports') return [];
  const pack = await loadAuPack(spec.kind, { loadPack });
  return auPackFacts(spec.kind, pack);
}

/**
 * Une couche de géographie : les aires des États, ou les points des villes,
 * des mines et des ports. Le compte de `getStats()` est le nombre d'objets
 * réellement ajoutés à la scène — pas le nombre de lignes du fichier source.
 */
function createAuGeoLayer(spec, { overlayHost, loadPack, readPorts }) {
  const color = Cesium.Color.fromCssColorString(GEO_COLORS[spec.id]);
  const isArea = spec.kind === 'states';
  let viewer = null;
  let collection = null;
  let dataSource = null;
  let enabled = false;
  let facts = null;
  let objects = [];
  let drawn = 0;
  let polygonsDrawn = 0;
  let error = null;
  let loading = false;
  let request = null;

  function fiche() {
    return auGeographyFiche(spec, facts);
  }

  function addStateAreas(viewerInstance) {
    if (!dataSource) return;
    dataSource.entities.removeAll();
    (facts?.objects || []).forEach((unit, index) => {
      const tint = Cesium.Color.fromCssColorString(
        ['#f59e0b', '#ea8c1f', '#d97706', '#ca8a04', '#b45309', '#fbbf24', '#f97316', '#eab308', '#fb923c'][
          index % 9
        ],
      );
      unit.polygons.forEach((polygon, part) => {
        const [outer, ...holes] = polygon;
        dataSource.entities.add({
          id: `au-states:${unit.code}:${part}`,
          polygon: {
            hierarchy: new Cesium.PolygonHierarchy(
              outer.map(([lon, lat]) => Cesium.Cartesian3.fromDegrees(lon, lat)),
              holes.map(
                (hole) =>
                  new Cesium.PolygonHierarchy(
                    hole.map(([lon, lat]) =>
                      Cesium.Cartesian3.fromDegrees(lon, lat),
                    ),
                  ),
              ),
            ),
            material: new Cesium.ColorMaterialProperty(tint.withAlpha(0.32)),
          },
          polyline: {
            positions: outer.map(([lon, lat]) =>
              Cesium.Cartesian3.fromDegrees(lon, lat),
            ),
            clampToGround: true,
            width: 2,
            material: new Cesium.ColorMaterialProperty(tint.withAlpha(0.95)),
          },
        });
      });
    });
    viewerInstance.scene.requestRender?.();
  }

  function addPointObjects() {
    if (!collection) return;
    collection.removeAll();
    const max = spec.kind === 'cities' ? 18 : 9;
    const min = spec.kind === 'cities' ? 7 : 5;
    for (const object of objects) {
      let pixelSize = min;
      if (spec.kind === 'cities') {
        const population = Number(object.population) || 0;
        const scale = Math.sqrt(population / 100_000);
        pixelSize = Math.max(min, Math.min(max, min + scale * 2.2));
      }
      collection.add({
        position: Cesium.Cartesian3.fromDegrees(object.lon, object.lat),
        pixelSize,
        color: color.withAlpha(0.9),
        outlineColor: Cesium.Color.WHITE.withAlpha(0.85),
        outlineWidth: 1,
        disableDepthTestDistance: 2500,
        id: { layerId: spec.id, object },
      });
    }
    viewer?.scene.requestRender?.();
  }

  function publishLabels() {
    if (!enabled || !viewer) return;
    const entries = objects.slice(0, 40).map((object) => {
      const position = isArea
        ? object.label
        : { lat: object.lat, lon: object.lon };
      if (!position) return null;
      const title =
        spec.kind === 'cities' && formatPopulation(object.population)
          ? `${object.name} · ${formatPopulation(object.population)}`
          : object.name;
      return {
        id: `${spec.id}:label:${object.code || object.id || object.name}`,
        position: Cesium.Cartesian3.fromDegrees(position.lon, position.lat),
        variant: 'label',
        title,
        accent: GEO_COLORS[spec.id],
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
      };
    });
    overlayHost.setEntries(spec.id, entries.filter(Boolean), {
      cohortLimit: 40,
      collisionCapacity: 60,
      moving: false,
    });
  }

  function apply() {
    if (isArea) {
      addStateAreas(viewer);
      polygonsDrawn = (facts?.objects || []).reduce(
        (sum, unit) => sum + (unit.polygons || []).length,
        0,
      );
    } else {
      addPointObjects();
      polygonsDrawn = 0;
    }
    drawn = enabled ? objects.length : 0;
    if (enabled) publishLabels();
  }

  async function ensure() {
    if (!enabled) return false;
    if (spec.kind === 'ports') return readPortsNow();
    if (facts) {
      apply();
      return true;
    }
    if (loading) return false;
    loading = true;
    try {
      facts = await loadGeoObjects(spec, { loadPack });
      if (!enabled) return false;
      objects = facts.objects || [];
      error = null;
      apply();
      return true;
    } catch (nextError) {
      error = nextError;
      drown();
      return false;
    } finally {
      loading = false;
    }
  }

  function drown() {
    drawn = 0;
    overlayHost.clearSource(spec.id);
    if (isArea && dataSource) dataSource.entities.removeAll();
    if (collection) collection.removeAll();
  }

  /**
   * La sélection des ports : la couche `world-ports` est lue avec son propre
   * lecteur, puis filtrée ici. Une seule donnée, une seule règle de filtrage.
   */
  async function readPortsNow() {
    request?.abort();
    const controller = new AbortController();
    request = controller;
    loading = true;
    try {
      const payload = await readPorts({ signal: controller.signal });
      if (!enabled || controller.signal.aborted) return false;
      const allPoints = payload?.points || [];
      const polygons = await australiaPolygons({ loadPack });
      const selected = selectAustralianPorts(allPoints, polygons);
      objects = selected.points.map((point) => ({
        id: point.meta || point.title,
        name: point.title,
        lat: point.lat,
        lon: point.lon,
        meta: point.meta || null,
      }));
      const meta = payload?.meta || {};
      facts = {
        count: objects.length,
        detail: msg('sélection de la couche Ports mondiaux'),
        buildAt: meta['Date de lecture'] || null,
        meta,
        threshold: null,
        objects,
      };
      error = null;
      apply();
      return true;
    } catch (nextError) {
      if (nextError?.name === 'AbortError') return false;
      error = nextError;
      facts = null;
      objects = [];
      drown();
      return false;
    } finally {
      if (request === controller) request = null;
      loading = false;
    }
  }

  return {
    id: spec.id,
    name: spec.name,
    icon: spec.icon,
    panelGroup: AU_GEO_PANEL_GROUP,
    panelGroupOrder: AU_GEO_PANEL_ORDER,
    source: spec.attribution,
    updateInterval: spec.kind === 'ports' ? 12 * 60 * 60 * 1000 : 0,

    getSourceAvailability() {
      if (spec.kind !== 'ports')
        return { available: true, source: spec.id, reason: null };
      const parent = worldEntry(AU_PORTS_PARENT_LAYER);
      if (!parent)
        return {
          available: false,
          source: spec.id,
          reason: 'couche world-ports absente du registre',
        };
      return {
        available: parent.access === 'live',
        source: spec.id,
        reason: parent.access === 'live' ? null : 'la couche world-ports n’est pas lisible ici',
      };
    },

    init(nextViewer) {
      viewer = nextViewer;
      if (isArea) {
        dataSource = new Cesium.CustomDataSource(spec.id);
        dataSource.show = false;
        viewer.dataSources.add(dataSource);
      } else {
        collection = new Cesium.PointPrimitiveCollection();
        collection.show = false;
        viewer.scene.primitives.add(collection);
      }
      overlayHost.setVisible(spec.id, false);
    },

    enable() {
      enabled = true;
      if (dataSource) dataSource.show = true;
      if (collection) collection.show = true;
      overlayHost.setVisible(spec.id, true);
      void ensure();
      return true;
    },

    disable() {
      enabled = false;
      request?.abort();
      request = null;
      if (dataSource) dataSource.show = false;
      if (collection) {
        collection.show = false;
        collection.removeAll();
      }
      overlayHost.clearSource(spec.id);
      overlayHost.setVisible(spec.id, false);
      drawn = 0;
      return true;
    },

    async update() {
      return ensure();
    },

    destroy() {
      enabled = false;
      request?.abort();
      request = null;
      overlayHost.clearSource(spec.id);
      overlayHost.setVisible(spec.id, false);
      if (dataSource && viewer) {
        try {
          viewer.dataSources.remove(dataSource, true);
        } catch {
          // La scène peut déjà être détruite avec la page.
        }
      }
      if (collection && viewer) {
        try {
          viewer.scene.primitives.remove(collection);
        } catch {
          // La scène peut déjà être détruite avec la page.
        }
      }
      dataSource = null;
      collection = null;
      viewer = null;
    },

    /** Les objets réellement dessinés, un par ligne. */
    getPoints() {
      if (!enabled) return [];
      return objects.map((object) => ({
        ...object,
        layerId: spec.id,
      }));
    },

    getFiche() {
      return fiche();
    },

    /**
     * `count` est le nombre d'objets ajoutés à la scène : des aires pour les
     * États, des points pour le reste. Éteinte, la couche n'annonce rien.
     */
    getStats() {
      const count = enabled ? drawn : 0;
      return {
        count,
        polygons: enabled ? polygonsDrawn : 0,
        countLabel: enabled
          ? [
              `${count} ${spec.unit}`,
              polygonsDrawn ? `${polygonsDrawn} ${msg('polygones')}` : '',
              auGeoLayerCadence(spec),
              spec.selectionOf
                ? `${msg('sélection de')} ${spec.selectionOf}`
                : facts?.detail || '',
            ]
              .filter(Boolean)
              .join(' · ')
          : '',
        source: spec.attribution,
        sourceVerbatim: true,
        cadence: auGeoLayerCadence(spec),
        selectionOf: spec.selectionOf || null,
        // L'heure de lecture du paquet n'est pas une fraîcheur de donnée :
        // une édition Natural Earth ne se met pas à jour à cette heure-là.
        lastUpdate: spec.kind === 'ports' && facts?.buildAt ? Date.parse(facts.buildAt) : null,
        measuredAt: facts?.buildAt || null,
        derived: false,
        statusMessage: loading ? msg('lecture en cours') : null,
        error: error ? String(error.message || error) : null,
      };
    },

    getRowControls() {
      return {
        // Éteinte, la couche n'annonce aucun compte ; allumée, elle donne les
        // objets réellement dessinés, polygones compris.
        info: auGeographyRowInfo(
          spec,
          enabled ? { ...(facts || {}), count: drawn, polygons: polygonsDrawn } : null,
        ),
        infoTitle: spec.attribution,
      };
    },

    hasRowControls() {
      return true;
    },

    getAnalystRecords(maxCount = 500) {
      if (!enabled) return [];
      return objects.slice(0, maxCount).map((object) => ({
        layerId: spec.id,
        column: GEO_COLUMN[spec.id],
        ...object,
      }));
    },
  };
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
