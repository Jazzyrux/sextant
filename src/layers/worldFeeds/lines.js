/**
 * Les couches linéaires d'ATLAS : un tracé du début à sa fin, pas un point.
 *
 * Une couche linéaire lit un relevé (`data/layers/<id>.json`, ou la route
 * `/api/world/read?id=<id>`) dont chaque objet porte sa géométrie entière :
 * `parts` est la liste de ses tronçons, chaque tronçon la liste de ses sommets
 * `[lon, lat]`. Rien n'est simplifié, échantillonné ni plafonné : tous les
 * objets, tous les tronçons et tous les sommets sont dessinés.
 *
 * Une couleur par famille (canal, rivière, lac, route, rail, trajet) et une
 * épaisseur qui suit le zoom. Un lac se dessine par son contour, fermé. Aucune
 * couche n'est retirée de la carte : un objet sans coordonnée reste compté et
 * nommé dans la fiche, jamais dessiné au hasard.
 */
import * as Cesium from 'cesium';
import { msg } from '../../i18n/marker.js';
import {
  readWorldEntry,
  snapshotUrl,
} from '../../worldFeeds/readSource.js';

/** Une couleur par famille. La famille vient de l'objet, sinon de la couche. */
export const FAMILY_COLORS = Object.freeze({
  canal: '#38bdf8',
  river: '#3b82f6',
  lake: '#22d3ee',
  road: '#f59e0b',
  rail: '#a78bfa',
  route: '#f472b6',
});

/** La couleur d'une famille ; le bleu des rivières sert de repli. */
export function familyColor(kind) {
  return FAMILY_COLORS[String(kind || '')] || FAMILY_COLORS.river;
}

const EMPTY = msg('Aucun tracé publié pour cette couche.');
const LOADED = msg('Couche linéaire chargée');
const UNAVAILABLE = msg('Couche linéaire indisponible');
const READ_INTERVAL_MS = 5 * 60 * 1000;

/**
 * L'épaisseur d'un tracé, en pixels, selon la hauteur de la caméra.
 *
 * Loin, le tracé reste fin pour ne pas couvrir le globe ; près, il s'épaissit
 * pour rester lisible. L'épaisseur ne change jamais les données : elle ne
 * touche qu'au rendu.
 */
export function widthForHeight(cameraHeight) {
  const height = Number(cameraHeight);
  if (!Number.isFinite(height)) return 2;
  if (height > 8_000_000) return 1.2;
  if (height > 3_000_000) return 1.8;
  if (height > 1_000_000) return 2.4;
  if (height > 400_000) return 3;
  if (height > 150_000) return 3.8;
  if (height > 50_000) return 4.8;
  return 6;
}

function safeColor(css) {
  try {
    return Cesium.Color.fromCssColorString(css);
  } catch {
    return Cesium.Color.WHITE;
  }
}

/** Le nombre de tronçons d'un objet. */
function partsOf(feature) {
  return Array.isArray(feature?.parts) ? feature.parts : [];
}

/** Les sommets valides d'un tronçon, sans rien retirer d'autre. */
function validPart(part) {
  return (Array.isArray(part) ? part : []).filter(
    (point) =>
      Array.isArray(point) &&
      Number.isFinite(Number(point[0])) &&
      Number.isFinite(Number(point[1])),
  );
}

/** Un anneau fermé : le dernier point répété est retiré, `loop` le referme. */
function ringForLoop(part) {
  const ring = validPart(part);
  if (ring.length > 2) {
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (first[0] === last[0] && first[1] === last[1]) return ring.slice(0, -1);
  }
  return ring;
}

/**
 * Dessine tous les objets, tronçon par tronçon, avec l'ajout fourni.
 *
 * C'est le seul chemin de dessin de la couche, et il est testable sans toile :
 * ce que cette fonction ajoute est exactement ce que la carte dessine. Un
 * tronçon de moins de deux sommets ne fait pas un trait ; il est compté à part
 * dans la fiche, jamais dessiné au hasard.
 *
 * @param {Array} features les objets du relevé
 * @param {(feature: object, flat: number[], isRing: boolean) => boolean|undefined} add
 * @returns {{ objects: number, polylines: number, skipped: number }}
 */
export function drawFeatures(features, add) {
  let objects = 0;
  let polylines = 0;
  let skipped = 0;
  for (const feature of features) {
    const isRing = feature?.geometry === 'polygon';
    let added = 0;
    for (const part of partsOf(feature)) {
      const points = isRing ? ringForLoop(part) : validPart(part);
      if (points.length < 2) {
        skipped += 1;
        continue;
      }
      const flat = [];
      for (const [lon, lat] of points) flat.push(Number(lon), Number(lat));
      if (add(feature, flat, isRing) !== false) added += 1;
    }
    if (added) {
      objects += 1;
      polylines += added;
    }
  }
  return { objects, polylines, skipped };
}

/**
 * La fiche d'un objet : sa source, sa longueur et ses tronçons. Un tracé
 * dérivé le dit, et dit sur quoi il repose.
 */
export function describeFeature(feature) {
  const lines = [];
  lines.push(String(feature?.title || feature?.id || 'Objet sans nom'));
  if (feature?.source) lines.push(`Source : ${feature.source}`);
  const length = Number(feature?.lengthKm);
  const parts = partsOf(feature).length;
  const vertices = Number(feature?.vertices) || 0;
  const troncons = `${parts} tronçon${parts > 1 ? 's' : ''}`;
  const shape = feature?.geometry === 'polygon' ? 'contour' : troncons;
  const lengthText = Number.isFinite(length)
    ? `${length.toFixed(1)} km`
    : 'longueur non publiée';
  lines.push(`${lengthText} · ${shape} · ${vertices} sommets`);
  if (feature?.derived === true)
    lines.push('Tracé dérivé des deux extrémités.');
  if (feature?.unplaced === true) lines.push('Sans coordonnée : posé hors carte.');
  return lines.join('\n');
}

/** Le JSON d'une adresse, ou `null` : une page HTML n'est pas un relevé. */
async function readJsonAt(url, fetchImpl) {
  const response = await fetchImpl(url, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  if (!response?.ok) return null;
  const body = await response.json().catch(() => null);
  return body && typeof body === 'object' ? body : null;
}

/** L'adresse d'un morceau : `snapshotUrl` construit `data/layers/<id>.json`. */
function partUrl(file, base) {
  return snapshotUrl(String(file || '').replace(/\.json$/i, ''), base);
}

/**
 * Tous les morceaux d'un relevé découpé, ou une erreur nommée.
 *
 * Un morceau manquant, illisible, ou d'un autre compte arrête la lecture : la
 * carte ne dessine jamais un relevé partiel en silence, et le compte dessiné
 * est celui de l'index.
 *
 * @param {{id?: string, count?: number, parts?: Array, header?: object}} index
 * @param {{fetchImpl?: Function, base?: string}} [options]
 */
export async function readSplitSnapshot(index, { fetchImpl = (...args) => fetch(...args), base = '/' } = {}) {
  const features = [];
  for (const part of index.parts || []) {
    const body = await readJsonAt(partUrl(part.file, base), fetchImpl);
    if (!body) throw new Error(`Morceau manquant : ${part.file}`);
    if (!Array.isArray(body.features))
      throw new Error(`Morceau illisible : ${part.file}`);
    const announced = Number(part.objects);
    if (Number.isFinite(announced) && body.features.length !== announced)
      throw new Error(
        `Morceau incomplet : ${part.file} (${body.features.length} objets sur ${announced})`,
      );
    features.push(...body.features);
  }
  const announcedTotal = Number(index.count);
  if (features.length !== announcedTotal)
    throw new Error(
      `Relevé incomplet : ${features.length} objets sur ${announcedTotal}`,
    );
  return {
    ...(index.header || {}),
    ok: true,
    id: index.id || null,
    count: announcedTotal,
    parts: index.parts,
    features,
  };
}

/**
 * Une couche linéaire.
 *
 * @param {{
 *   id: string,
 *   label: string,
 *   entry?: string,
 *   family?: string,
 *   color?: string,
 *   icon?: string,
 *   source?: string,
 *   fetchImpl?: Function,
 *   onSelect?: Function,
 * }} options
 */
export function createGeometryLinesLayer({
  id = '',
  label = '',
  entry = '',
  family = 'river',
  color = '',
  icon = 'timeline',
  source = '',
  fetchImpl = (...args) => fetch(...args),
  onSelect = null,
} = {}) {
  if (!id) throw new TypeError('A geometry layer needs an id');

  let viewer = null;
  let collection = null;
  let enabled = false;
  let payload = null;
  let features = [];
  let selected = null;
  let lastRead = null;
  let error = null;
  let statusMessage = EMPTY;
  let inflight = null;
  let widthPx = 2;
  let widthTimer = null;
  let cameraListener = null;
  let clickHandler = null;
  const shade = safeColor(color || familyColor(family));

  const entryId = String(entry || id);
  const entryColour = familyColor(family);

  // Un relevé de 104 400 tracés posé d'un coup gèle la page plusieurs
  // minutes : le dessin avance par tranches et rend la main entre deux. Tous
  // les objets sont posés, aucun n'est omis ; seule la cadence change.
  const DRAW_SLICE = 2000;
  let drawGeneration = 0;

  /** Une matière par couleur : 104 400 matières coûteraient tout le budget. */
  const materials = new Map();
  function materialFor(kind) {
    const css = FAMILY_COLORS[kind] || entryColour;
    let material = materials.get(css);
    if (!material) {
      material = Cesium.Material.fromType('Color', {
        color: Cesium.Color.fromCssColorString(css),
      });
      materials.set(css, material);
    }
    return material;
  }

  /** Rend la main : une image si la scène en a, sinon la boucle d'événements. */
  function nextSlice(step) {
    const raf = globalThis.requestAnimationFrame;
    if (typeof raf === 'function') raf(() => step());
    else setTimeout(step, 0);
  }

  /**
   * Dessine tous les objets du relevé, dans l'ordre de la source, par tranches.
   *
   * Le dessin passe par `drawFeatures` : le test des comptes compte les mêmes
   * objets que la carte.
   */
  function render() {
    if (!collection) return 0;
    drawGeneration += 1;
    const generation = drawGeneration;
    collection.removeAll();
    let cursor = 0;
    const step = () => {
      if (!collection || generation !== drawGeneration) return;
      const end = Math.min(features.length, cursor + DRAW_SLICE);
      drawFeatures(features.slice(cursor, end), (feature, flat, isRing) =>
        addFlatPart(flat, feature, isRing) !== false,
      );
      cursor = end;
      if (cursor < features.length) nextSlice(step);
      else applyWidth(widthForHeight(viewer?.camera?.positionCartographic?.height));
    };
    step();
    return collection.length;
  }

  /** Ajoute un trait déjà mis à plat (`[lon, lat, lon, lat…]`). */
  function addFlatPart(flat, feature, isRing) {
    if (flat.length < 4) return 0;
    const polyline = collection.add({
      positions: Cesium.Cartesian3.fromDegreesArray(flat),
      width: widthPx,
      loop: isRing === true,
      material: materialFor(feature?.kind || family),
      id: feature,
    });
    return polyline ? 1 : 0;
  }

  // Une couche de plus de 20 000 tracés garde l'épaisseur de son premier
  // dessin : chaque changement d'épaisseur salit la collection entière, et la
  // caméra en demande plusieurs par seconde. La géométrie ne change pas.
  const WIDTH_RETUNE_LIMIT = 20000;

  /** L'épaisseur suit le zoom sans relire les données. */
  function applyWidth(next) {
    const width = Number(next);
    if (!collection || !Number.isFinite(width) || width === widthPx) return;
    widthPx = width;
    if (collection.length > WIDTH_RETUNE_LIMIT) return;
    for (let index = 0; index < collection.length; index += 1) {
      const polyline = collection.get(index);
      if (polyline) polyline.width = width;
    }
  }

  function refreshWidth() {
    if (!viewer) return;
    if (widthTimer) return;
    widthTimer = setTimeout(() => {
      widthTimer = null;
      applyWidth(widthForHeight(viewer?.camera?.positionCartographic?.height));
    }, 80);
  }

  /** Le clic retient l'objet touché et publie sa fiche. */
  function installPicking() {
    const canvas = viewer?.scene?.canvas;
    if (!canvas || clickHandler) return;
    clickHandler = new Cesium.ScreenSpaceEventHandler(canvas);
    clickHandler.setInputAction((event) => {
      const picked = viewer.scene.pick(event.position);
      const feature = picked?.id;
      if (!feature || !Array.isArray(feature.parts)) return;
      selected = feature;
      if (typeof onSelect === 'function') onSelect(feature, describeFeature(feature));
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
  }

  function clearPicking() {
    if (clickHandler && !clickHandler.isDestroyed()) clickHandler.destroy();
    clickHandler = null;
  }

  /**
   * Le relevé embarqué d'abord : c'est lui qui porte la géométrie entière que
   * le build a lue. La route ne prend sa place que quand le fichier manque —
   * un site publié sans serveur n'a pas d'autre relevé.
   */
  async function readSnapshot() {
    const base = import.meta?.env?.BASE_URL || '/';
    // Une couche découpée s'annonce par son index : un relevé de 70 Mo ne
    // passe pas la limite de 25 Mo par fichier du déploiement.
    const index = await readJsonAt(snapshotUrl(`${entryId}.parts`, base), fetchImpl);
    if (index && Array.isArray(index.parts))
      return await readSplitSnapshot(index, { fetchImpl, base });
    const single = await readJsonAt(snapshotUrl(entryId, base), fetchImpl);
    return single && typeof single === 'object' ? single : null;
  }

  async function load() {
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        const snapshot = await readSnapshot();
        const body = snapshot || (await readWorldEntry(entryId, { fetchImpl }));
        if (body?.ok === false) {
          payload = body;
          features = [];
          error = new Error(body.reason || 'source injoignable');
          statusMessage = UNAVAILABLE;
        } else if (!Array.isArray(body?.features)) {
          payload = body;
          features = [];
          error = new Error('relevé sans géométrie');
          statusMessage = UNAVAILABLE;
        } else {
          payload = body;
          features = Array.isArray(body?.features) ? body.features : [];
          error = null;
          statusMessage = features.length ? LOADED : EMPTY;
        }
      } catch (loadError) {
        payload = null;
        features = [];
        error = loadError;
        statusMessage = UNAVAILABLE;
      } finally {
        lastRead = Date.now();
        inflight = null;
      }
      render();
      return features.length > 0;
    })();
    return inflight;
  }

  /** Un objet est placé quand un tronçon porte assez de sommets pour un trait. */
  function isPlaced(feature) {
    const minimal = feature?.geometry === 'polygon' ? 3 : 2;
    return partsOf(feature).some((part) => validPart(part).length >= minimal);
  }

  /** Les objets placés : ceux dont un tronçon porte au moins deux sommets. */
  function placedFeatures() {
    return features.filter(isPlaced);
  }

  function unplacedFeatures() {
    return features.filter((feature) => !isPlaced(feature));
  }

  return {
    id,
    name: label,
    icon,
    panelGroup: msg('Tracés'),
    panelGroupOrder: 45,
    get source() {
      return payload?.attribution || source || entryId;
    },
    updateInterval: READ_INTERVAL_MS,

    getSourceAvailability() {
      return { available: true, source: entryId, reason: null };
    },

    init(nextViewer) {
      viewer = nextViewer;
      collection = new Cesium.PolylineCollection();
      collection.show = false;
      viewer.scene.primitives.add(collection);
      cameraListener = () => refreshWidth();
      viewer.camera.changed.addEventListener(cameraListener);
      installPicking();
    },

    enable() {
      enabled = true;
      if (collection) collection.show = true;
      void load();
      return true;
    },

    disable() {
      enabled = false;
      if (collection) collection.show = false;
      return true;
    },

    async update() {
      if (!enabled) return true;
      return load();
    },

    destroy() {
      enabled = false;
      // Une tranche en attente s'arrête : la génération a changé.
      drawGeneration += 1;
      if (widthTimer) {
        clearTimeout(widthTimer);
        widthTimer = null;
      }
      if (cameraListener && viewer?.camera?.changed)
        viewer.camera.changed.removeEventListener(cameraListener);
      cameraListener = null;
      clearPicking();
      features = [];
      selected = null;
      if (collection && viewer) {
        try {
          viewer.scene.primitives.remove(collection);
        } catch {
          // La scène peut déjà être démolie avec la page.
        }
      }
      collection = null;
      viewer = null;
    },

    /** Rien à dessiner sans géométrie : la fiche le dit, la carte reste vide. */
    getRenderStats() {
      return {
        label,
        family,
        color: shade.toCssColorString(),
        features: features.length,
        drawn: collection ? collection.length : 0,
        visible: Boolean(enabled && collection?.show),
        widthPx,
        singleVertexFeatures: features.filter((feature) => !isPlaced(feature)).length,
      };
    },

    getStats() {
      const placed = placedFeatures();
      const unplaced = unplacedFeatures();
      const families = {};
      let parts = 0;
      let vertices = 0;
      let lengthKm = 0;
      for (const feature of features) {
        const kind = String(feature?.kind || family);
        families[kind] = (families[kind] || 0) + 1;
        parts += partsOf(feature).length;
        vertices += Number(feature?.vertices) || 0;
        lengthKm += Number(feature?.lengthKm) || 0;
      }
      return {
        count: Number(payload?.count) || features.length,
        features: features.length,
        placed: placed.length,
        unplaced: unplaced.length,
        parts,
        vertices,
        lengthKm: Number(lengthKm.toFixed(1)),
        families,
        label,
        provider: payload?.provider || '',
        attribution: payload?.attribution || '',
        license: payload?.license || '',
        sourceUrl: payload?.sourceUrl || '',
        readAt: Number(payload?.readAt) || lastRead,
        lastRead,
        error: error ? error.message : null,
        statusMessage,
        selected: selected ? describeFeature(selected) : null,
      };
    },

    /** Chaque objet avec sa fiche : source, longueur, tronçons, sommets. */
    getAnalystRecords(maxCount = Infinity) {
      if (!enabled) return [];
      const limit = Number.isFinite(maxCount) ? Math.max(0, maxCount) : features.length;
      return features.slice(0, limit).map((feature) => ({
        ...feature,
        text: describeFeature(feature),
      }));
    },
  };
}
