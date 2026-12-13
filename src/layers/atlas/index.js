import * as Cesium from 'cesium';
import { msg } from '../../i18n/marker.js';
import {
  CHOROPLETH_BUCKETS,
  NO_VALUE_COLOR,
  buildChoropleth,
  choroplethLegend,
  countryShapeMetadata,
  loadCountryShapes,
} from './choropleth.js';
import { atlasCategoryCounts, atlasLabel } from './policy.js';
export * from './policy.js';
export {
  buildChoropleth,
  choroplethLegend,
  countryCodeOf,
  quantileThresholds,
} from './choropleth.js';

const LABEL_LIMIT = 12;
// La route pagine : la couche boucle jusqu'à la dernière page, sans plafond.
// Le dessin avance par paquets d'une image pour que le navigateur ne gèle pas.
const PAGE_SIZE = 5000;
const DRAW_BATCH = 5000;
const EMPTY = msg('Aucun lieu publié pour cette couche.');
const LOADED = msg('Couche d’atlas chargée');
const UNAVAILABLE = msg('Couche d’atlas indisponible');

/**
 * Une couche thématique de l'atlas CKAN.
 *
 * Elle lit `/api/pipeline/atlas/<id>/points`, où le pipeline a converti une
 * publication réelle en points `layer-point/1`. Chaque point garde sa source,
 * son jeu, sa licence et sa catégorie ; un polygone est réduit à son centroïde
 * et signalé comme estimé.
 *
 * @param {{overlayHost: object, config: object, fetchImpl?: Function}} options
 */
export function createAtlasLayer({
  overlayHost,
  config,
  fetchImpl = (...args) => fetch(...args),
} = {}) {
  if (!overlayHost) throw new TypeError('Atlas requires an overlay host');
  if (!config?.id) throw new TypeError('Atlas requires a layer config');
  const overlaySourceId = config.id;
  let viewer = null;
  let collection = null;
  let enabled = false;
  let points = [];
  // Le relevé pays d'un site sans serveur : une valeur par code ISO, sans
  // point. Il remplace les points quand la route de l'atlas n'est pas là.
  let staticCountries = [];
  let statusMessage = EMPTY;
  let lastUpdate = null;
  let error = null;
  let inflight = null;
  const palette = new Map();
  let aggregated = false;
  // Choroplèthe : le pays colorié est le défaut ; les points restent une
  // option. `choropleth` porte le résultat calculé, jamais une intention.
  let renderMode = 'auto';
  let choropleth = null;
  let choroplethShapes = new Map();
  let choroplethSource = null;
  let choroplethToken = 0;
  // Dessin progressif des points : `drawn` compte les primitives réelles.
  let queue = [];
  let pumping = null;
  let generation = 0;
  let loadHeight = null;
  let reloadTimer = null;
  let activeLevel = null;
  let cameraListener = null;

  // Plus on zoome, plus les mailles fines de l'indicateur apparaissent. Une
  // couche à un seul niveau ignore ce filtre : tous ses points restent visibles.
  const LEVEL_HEIGHT = Object.freeze({
    1: 3_000_000,
    2: 800_000,
    3: 200_000,
  });

  function targetLevel() {
    if (!Array.isArray(config.levelList) || config.levelList.length < 2)
      return null;
    const height = Number(viewer?.camera?.positionCartographic?.height);
    if (!Number.isFinite(height)) return 1;
    if (height > LEVEL_HEIGHT[1]) return 1;
    if (height > LEVEL_HEIGHT[2]) return 2;
    if (height > LEVEL_HEIGHT[3]) return 3;
    return Math.max(...config.levelList.map((entry) => entry.value));
  }

  function visiblePoints() {
    if (activeLevel === null) return points;
    const filtered = points.filter(
      (point) => Number(point.level || 3) <= activeLevel,
    );
    return filtered.length ? filtered : points;
  }

  function updateLevel() {
    const next = targetLevel();
    if (next === activeLevel) return;
    activeLevel = next;
    render();
  }

  // Le type publié colore le point ; la couleur ne remplace jamais le nom.
  function pointColor(point, alpha) {
    const css = config.categoryColors?.[point.category] || config.color;
    const key = `${css}|${alpha}`;
    let value = palette.get(key);
    if (!value) {
      value = Cesium.Color.fromCssColorString(css).withAlpha(alpha);
      palette.set(key, value);
    }
    return value;
  }

  function cameraHeight() {
    const height = Number(viewer?.camera?.positionCartographic?.height);
    return Number.isFinite(height) ? height : null;
  }

  /** La fenêtre visible en degrés, ou null quand le globe entier est visible. */
  function visibleBbox() {
    const rectangle = viewer?.camera?.computeViewRectangle?.();
    if (!rectangle) return null;
    const west = Cesium.Math.toDegrees(rectangle.west);
    const south = Cesium.Math.toDegrees(rectangle.south);
    const east = Cesium.Math.toDegrees(rectangle.east);
    const north = Cesium.Math.toDegrees(rectangle.north);
    if (![west, south, east, north].every(Number.isFinite)) return null;
    if (east - west > 300) return null;
    return [west, south, east, north];
  }

  /** La maille de base de la couche, élargie quand l'écran couvre un pays. */
  function gridForHeight() {
    const base = Number(config.aggregate) || 0.005;
    const height = cameraHeight() || 0;
    if (height > 3_000_000) return base * 40;
    if (height > 1_000_000) return base * 10;
    if (height > 400_000) return base * 2;
    return base;
  }

  function shouldAggregate() {
    const height = cameraHeight();
    return Boolean(config.aggregate && height && height > 250_000);
  }

  function nextFrame() {
    return new Promise((resolve) => {
      if (typeof globalThis.requestAnimationFrame === 'function')
        globalThis.requestAnimationFrame(() => resolve());
      else setTimeout(resolve, 0);
    });
  }

  function addPointBatch(batch) {
    for (const point of batch) {
      const cellCount = Number(point.count) || 0;
      collection.add({
        position: Cesium.Cartesian3.fromDegrees(point.lon, point.lat),
        pixelSize: cellCount
          ? Math.min(30, 8 + Math.log2(cellCount) * 3)
          : point.positionEstimated === true
            ? 6
            : 7,
        color: pointColor(point, point.positionEstimated === true ? 0.78 : 0.92),
        outlineColor: Cesium.Color.BLACK.withAlpha(0.8),
        outlineWidth: 1,
        disableDepthTestDistance: 2500,
        id: point,
      });
    }
  }

  /**
   * Dessine la file par paquets : tout finit dessiné, rien ne fige l'écran.
   *
   * La promesse est posée avant le corps : une tâche qui trouve une file vide
   * se termine aussitôt, mais son `finally` voit déjà `pumping` et le libère.
   */
  function pump() {
    if (pumping) return pumping;
    const mine = generation;
    let release;
    const task = new Promise((resolve) => {
      release = resolve;
    });
    pumping = task;
    (async () => {
      try {
        while (queue.length && mine === generation) {
          const batch = queue.splice(0, DRAW_BATCH);
          addPointBatch(batch);
          if (queue.length && mine === generation) await nextFrame();
        }
      } finally {
        if (pumping === task) pumping = null;
        release();
      }
    })();
    return task;
  }

  async function flushDraw() {
    while (queue.length) await (pumping || pump());
    if (pumping) await pumping;
  }

  /** Le mode réellement dessiné : le choix de la personne, sinon le défaut. */
  function effectiveRenderMode() {
    if (renderMode === 'points') return 'points';
    if (choropleth?.ok) return 'choropleth';
    // Une couche à maille publiée se dessine en chaleur par défaut : c'est le
    // rendu qui montre les très grands nombres d'un coup d'œil.
    heat = heat?.ok ? heat : buildHeat();
    return heat?.ok ? 'heat' : 'points';
  }

  function choroplethColor(css, alpha) {
    let color;
    try {
      color = Cesium.Color.fromCssColorString(css);
    } catch {
      color = Cesium.Color.GRAY;
    }
    return color.withAlpha(alpha);
  }

  function ensureChoroplethSource() {
    if (choroplethSource) return choroplethSource;
    choroplethSource = new Cesium.CustomDataSource(
      `atlas-choropleth:${overlaySourceId}`,
    );
    viewer.dataSources.add(choroplethSource);
    return choroplethSource;
  }

  /**
   * Un polygone par pays, rempli de sa couleur : une seule source de données
   * groupée, pas une entité par objet. Un pays sans valeur garde sa forme,
   * en gris et cerné, pour que l'absence se voie.
   */
  function drawChoropleth() {
    const source = ensureChoroplethSource();
    source.entities.removeAll();
    const outline = choroplethColor(NO_VALUE_COLOR, 0.9);
    for (const country of choropleth.countries) {
      const shape = choroplethShapes.get(country.code);
      if (!shape) continue;
      const html = shape.polygons
        .map((part) => {
          const outer = part[0];
          if (!outer || outer.length < 3) return null;
          const holes = part.slice(1).filter((ring) => ring.length >= 3);
          return new Cesium.PolygonHierarchy(
            Cesium.Cartesian3.fromDegreesArray(outer.flat()),
            holes.map(
              (ring) =>
                new Cesium.PolygonHierarchy(
                  Cesium.Cartesian3.fromDegreesArray(ring.flat()),
                ),
            ),
          );
        })
        .filter(Boolean);
      for (const [part, hierarchy] of html.entries()) {
        source.entities.add({
          id: `${overlaySourceId}:choropleth:${country.code}:${part}`,
          name: country.name,
          polygon: {
            hierarchy,
            height: 0,
            material: choroplethColor(
              country.color,
              country.hasValue ? 0.62 : 0.2,
            ),
            outline: !country.hasValue,
            outlineColor: outline,
          },
          properties: {
            countryCode: country.code,
            indicator: config.id,
            value: country.value,
            bucket: country.bucket,
            hasValue: country.hasValue,
          },
        });
      }
    }
    source.show = Boolean(enabled);
  }

  function labelEntries() {
    const overlay = [];
    if (effectiveRenderMode() === 'choropleth') {
      const top = choropleth.countries
        .filter((country) => country.hasValue)
        .sort((left, right) => right.value - left.value)
        .slice(0, LABEL_LIMIT);
      for (const country of top) {
        const shape = choroplethShapes.get(country.code);
        const ring = shape?.polygons?.[0]?.[0];
        if (!ring?.length) continue;
        // Le libellé se pose au centre de la forme, jamais à un point inventé.
        const lat = ring.reduce((sum, [, y]) => sum + y, 0) / ring.length;
        const lon = ring.reduce((sum, [x]) => sum + x, 0) / ring.length;
        overlay.push({
          id: `${overlaySourceId}:choropleth-label:${country.code}`,
          position: Cesium.Cartesian3.fromDegrees(lon, lat),
          variant: 'label',
          title: `${country.name} · ${Math.round(country.value)}`,
          accent: config.color,
          priority: LABEL_LIMIT - overlay.length,
          collisionGroup: 'ambient-label',
          paintLane: 'ambient-label',
          interactive: false,
          edgeFade: 'keyhole',
          horizonCull: true,
          terrainOcclusion: false,
          gapPx: 12,
          verticalOnly: true,
          placement: 'above',
        });
      }
      return overlay;
    }
    const sorted = visiblePoints()
      .filter(
        (point) => Number.isFinite(point.lat) && Number.isFinite(point.lon),
      )
      .slice()
      .sort((left, right) =>
        String(atlasLabel(left)).localeCompare(String(atlasLabel(right)), 'fr'),
      );
    for (const point of sorted.slice(0, LABEL_LIMIT)) {
      overlay.push({
        id: `${overlaySourceId}:${point.id}`,
        position: Cesium.Cartesian3.fromDegrees(point.lon, point.lat),
        variant: 'label',
        title: atlasLabel(point),
        accent: config.color,
        priority: LABEL_LIMIT - overlay.length,
        collisionGroup: 'ambient-label',
        paintLane: 'ambient-label',
        interactive: false,
        edgeFade: 'keyhole',
        horizonCull: true,
        terrainOcclusion: false,
        gapPx: 12,
        verticalOnly: true,
        placement: 'above',
      });
    }
    return overlay;
  }

  // La chaleur : une couche à maille publiée (DVF) se dessine en cases
  // colorées par leur densité, pas en points. Les étiquettes restent
  // disponibles : `renderMode: 'points'` les remet.
  let heat = null;
  // Ce que le relevé publie sur sa maille : pas, échelle de prix, date de
  // lecture. Il sert à la chaleur et à sa légende.
  let heatMeta = null;

  const nombre = (valeur) => new Intl.NumberFormat('fr-FR').format(valeur);

  function buildHeat() {
    const pas = Number(heatMeta?.pas) || 0;
    if (!pas) return null;
    const cells = points.filter(
      (point) =>
        Number.isFinite(point.lon) &&
        Number.isFinite(point.lat) &&
        Number(point.count) > 0,
    );
    if (!cells.length) return null;
    const max = cells.reduce((plus, cell) => Math.max(plus, Number(cell.count) || 0), 0);
    const total = cells.reduce((somme, cell) => somme + (Number(cell.count) || 0), 0);
    return { ok: true, pas, cells, max, total, echelle: heatMeta?.echelle || null };
  }

  /** Une couleur de chaleur : jaune pâle, orange, rouge sombre. */
  function heatColor(share) {
    const t = Math.max(0, Math.min(1, Number(share) || 0));
    const stops = [
      [253, 230, 138],
      [251, 146, 60],
      [185, 28, 28],
    ];
    const scaled = t * (stops.length - 1);
    const index = Math.min(stops.length - 2, Math.floor(scaled));
    const local = scaled - index;
    const from = stops[index];
    const to = stops[index + 1];
    const mix = from.map((valeur, i) => Math.round(valeur + (to[i] - valeur) * local));
    return Cesium.Color.fromBytes(mix[0], mix[1], mix[2], 190);
  }

  /** Une case par maille, remplie de sa couleur de densité. */
  function drawHeat() {
    const source = ensureChoroplethSource();
    source.entities.removeAll();
    const demi = heat.pas / 2;
    const max = Math.max(1, heat.max);
    for (const cell of heat.cells) {
      const share = Math.log1p(Number(cell.count) || 0) / Math.log1p(max);
      source.entities.add({
        rectangle: {
          coordinates: Cesium.Rectangle.fromDegrees(
            cell.lon - demi,
            cell.lat - demi,
            cell.lon + demi,
            cell.lat + demi,
          ),
          material: heatColor(share),
          height: 0,
        },
        // Cesium ramène un id objet à « [object Object] » : deux cases se
        // disputeraient le même id et une seule serait ajoutée.
        id: `maille:${cell.lon}:${cell.lat}`,
      });
    }
  }

  /** La légende de la chaleur : bornes, unité, ventes, échelle publiée. */
  function heatLegend() {
    if (!heat?.ok) return null;
    const echelle = heat.echelle || {};
    const prix =
      echelle.p05 && echelle.p95
        ? `Prix au m² publié : p05 ${nombre(echelle.p05)} €/m², p95 ${nombre(echelle.p95)} €/m².`
        : '';
    const tiers = [
      [1, Math.max(1, Math.round(heat.max / 3))],
      [Math.max(1, Math.round(heat.max / 3)), Math.max(2, Math.round((2 * heat.max) / 3))],
      [Math.max(2, Math.round((2 * heat.max) / 3)), heat.max],
    ];
    const couleurs = ['#fde68a', '#fb923c', '#b91c1c'];
    return {
      title: msg('Chaleur des ventes'),
      method: 'échelle logarithmique',
      unit: '',
      geometry: `maille ${Math.round(heat.pas * 111000)} m`,
      min: 1,
      max: heat.max,
      minLabel: '1 vente',
      maxLabel: `${nombre(heat.max)} ventes`,
      covered: heat.cells.length,
      coveredLabel: `${nombre(heat.cells.length)} mailles`,
      missing: 0,
      noValueColor: '#4b5563',
      reading: `${nombre(heat.total)} ventes dans ${nombre(heat.cells.length)} mailles. ${prix} Couleur = densité de ventes de la maille.`,
      provenance: {
        date: heatMeta?.readAt ? new Date(Number(heatMeta.readAt)).toISOString() : null,
      },
      buckets: tiers.map(([from, to], index) => ({
        color: couleurs[index],
        from,
        to,
        fromLabel: nombre(from),
        toLabel: nombre(to),
        countries: 0,
      })),
    };
  }

  function render() {
    if (!collection) return Promise.resolve();
    generation += 1;
    pumping = null;
    queue = [];
    collection.removeAll();
    const mode = effectiveRenderMode();
    if (mode === 'choropleth') {
      drawChoropleth();
      if (choroplethSource) choroplethSource.show = Boolean(enabled);
    } else if (mode === 'heat') {
      drawHeat();
      if (choroplethSource) choroplethSource.show = Boolean(enabled);
    } else if (choroplethSource) {
      choroplethSource.show = false;
      for (const shown of visiblePoints())
        if (Number.isFinite(shown.lat) && Number.isFinite(shown.lon))
          queue.push(shown);
    }
    if (enabled)
      overlayHost.setEntries(overlaySourceId, labelEntries(), {
        cohortLimit: LABEL_LIMIT,
        collisionCapacity: LABEL_LIMIT,
        moving: false,
      });
    return pump();
  }

  async function fetchPayload(path) {
    const response = await fetchImpl(path, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok)
      throw new Error(payload?.error || `HTTP ${response.status} sur ${path}`);
    if (payload?.ok === false)
      throw new Error(payload?.error || 'Couche d’atlas indisponible');
    return payload;
  }

  function scheduleReload() {
    if (!enabled || !config.aggregate) return;
    const height = cameraHeight();
    if (!height || !loadHeight) return;
    if (Math.abs(height - loadHeight) / Math.max(loadHeight, 1) < 0.35) return;
    if (reloadTimer) clearTimeout(reloadTimer);
    reloadTimer = setTimeout(() => {
      reloadTimer = null;
      if (enabled) void load();
    }, 300);
  }

  /*
   * Le relevé statique, quand le service n'est pas joignable (site publié sans
   * serveur). Le fichier `data/layers/<id>.json` porte ce que le pipeline a lu :
   * des points, ou une maille calculée sur eux. Il ne remplace pas le service :
   * il prend sa place quand il n'y a personne.
   */
  /** Un relevé publié de la couche, ou `null` : son absence n'est pas une erreur. */
  async function fetchStaticLayer(id) {
    try {
      const response = await fetchImpl(
        `/data/layers/${encodeURIComponent(id)}.json`,
        { headers: { Accept: 'application/json' }, cache: 'no-store' },
      );
      if (!response.ok) return null;
      return await response.json();
    } catch {
      return null;
    }
  }

  /** Ajoute les points d'un relevé (ou d'un de ses morceaux) à `merged`. */
  function pushPoints(merged, id, body) {
    const step = Number(body?.maille?.pas) || 0;
    for (const point of Array.isArray(body?.points) ? body.points : []) {
      if (!Number.isFinite(point?.lat) || !Number.isFinite(point?.lon)) continue;
      const count = Number(point.count) || 0;
      merged.push({
        ...point,
        id: point.id || `${id}:${merged.length}`,
        layerId: id,
        label: point.title || point.label || point.meta || id,
        name: point.title || null,
        count,
        grid: step || null,
        positionBasis: step ? 'grid-cell-centre' : 'published-point',
        positionEstimated: step ? true : point.positionEstimated === true,
      });
    }
    return step;
  }

  /**
   * Les morceaux d'une maille : une maille de 500 m sur la France entière ne
   * tient pas dans un fichier du déploiement, donc le relevé nomme ses
   * morceaux. Un morceau manquant ne vide pas les autres.
   */
  async function loadParts(merged, id, body) {
    let maille = false;
    for (const part of Array.isArray(body?.parts) ? body.parts : []) {
      const file = String(part?.file || '');
      if (!file) continue;
      try {
        const response = await fetchImpl(
          `/data/layers/${encodeURIComponent(file)}`,
          { headers: { Accept: 'application/json' }, cache: 'no-store' },
        );
        if (!response.ok) continue;
        const piece = await response.json();
        if (pushPoints(merged, id, { ...piece, maille: body.maille }))
          maille = true;
      } catch {
        // Un morceau absent ne vide pas les autres du même relevé.
      }
    }
    return maille;
  }

  async function loadStaticSnapshot() {
    // Le relevé pays de la couche elle-même, d'abord : un site publié sans
    // serveur n'a pas de route d'atlas, et un pays colorié n'a pas besoin de
    // ses points pour être dessiné.
    const own = await fetchStaticLayer(String(config.id));
    if (Array.isArray(own?.countries) && own.countries.length)
      return { points: [], maille: false, countries: own.countries };
    const ids =
      Array.isArray(config.members) && config.members.length
        ? config.members.map(String)
        : [String(config.id)];
    const merged = [];
    let maille = false;
    for (const id of ids) {
      try {
        const response = await fetchImpl(
          `/data/layers/${encodeURIComponent(id)}.json`,
          { headers: { Accept: 'application/json' }, cache: 'no-store' },
        );
        if (!response.ok) continue;
        const body = await response.json();
        if (Number(body?.pas) || Number(body?.maille?.pas)) {
          heatMeta = {
            pas: Number(body?.pas) || Number(body?.maille?.pas),
            echelle: body?.echelle || null,
            readAt: body?.readAt || null,
          };
        }
        if (pushPoints(merged, id, body)) maille = true;
        if (await loadParts(merged, id, body)) maille = true;
      } catch {
        // Une source absente ne vide pas les autres du même indicateur.
      }
    }
    if (!merged.length) return null;
    const bbox = visibleBbox();
    // Une maille se dessine entière : la couper au bord de l'écran laisserait
    // une bande sans case à chaque déplacement de caméra.
    const inside =
      bbox && !maille
        ? merged.filter(
            (point) =>
              point.lon >= bbox[0] &&
              point.lon <= bbox[2] &&
              point.lat >= bbox[1] &&
              point.lat <= bbox[3],
          )
        : merged;
    const shown = inside.length ? inside : merged;
    return { points: shown, maille };
  }

  /**
   * Construit le choroplèthe pays à partir des points déjà stockés.
   *
   * Une valeur par code ISO, des quantiles, une couleur par classe. Un pays
   * sans valeur garde sa forme avec son propre gris : il n'est jamais dessiné
   * comme un zéro. La provenance accompagne le résultat (source, licence,
   * date, géométrie), pour la fiche et pour la légende.
   */
  async function applyChoropleth() {
    const token = (choroplethToken += 1);
    try {
      const [shapes, meta] = await Promise.all([
        loadCountryShapes(),
        countryShapeMetadata().catch(() => null),
      ]);
      if (token !== choroplethToken) return;
      choroplethShapes = new Map(shapes.map((shape) => [shape.code, shape]));
      choropleth = buildChoropleth({
        points,
        countries: staticCountries,
        shapes,
        buckets: Number(config.choroplethBuckets) || CHOROPLETH_BUCKETS,
        unit: config.unit || 'objets',
        valueField: config.choroplethValueField || null,
        provenance: {
          source: config.source || null,
          licence:
            config.licence || config.license || 'Licences par source',
          date: config.generatedAt || null,
          indicator: config.id,
          indicatorLabel: config.label,
          sources: config.members || [],
          areas: config.countries || [],
          geometry: 'Natural Earth admin-0 — polygones complets',
          geometrySource: meta?.source || null,
          geometryUrl: meta?.url || null,
          geometryLicence: meta?.license || 'Domaine public',
          geometryCommit: meta?.commit || null,
          geometrySha256: meta?.sha256 || null,
        },
      });
    } catch (choroplethError) {
      // Un paquet absent ne fabrique pas de fausses valeurs : la couche reste
      // en points et l'erreur se lit dans le relevé.
      if (token === choroplethToken) {
        choropleth = null;
        error = choroplethError;
      }
    }
  }

  async function load() {
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        loadHeight = cameraHeight();
        const params = new URLSearchParams({ limit: String(PAGE_SIZE) });
        const bbox = visibleBbox();
        if (bbox) params.set('bbox', bbox.map((value) => value.toFixed(5)).join(','));
        if (shouldAggregate())
          params.set('grid', String(gridForHeight()));
        // La route pagine : on boucle jusqu'à la dernière page, sans plafond.
        // Chaque page arrivée est stockée et dessinée sans attendre la fin.
        let payload = await fetchPayload(`${config.endpoint}?${params}`);
        const collected = Array.isArray(payload?.points)
          ? [...payload.points]
          : [];
        let offset = Number(payload?.offset) || 0;
        let next = payload?.hasMore === true ? Number(payload.nextOffset) : NaN;
        while (Number.isFinite(next) && next > offset) {
          params.set('offset', String(next));
          payload = await fetchPayload(`${config.endpoint}?${params}`);
          if (Array.isArray(payload?.points)) collected.push(...payload.points);
          offset = next;
          next = payload?.hasMore === true ? Number(payload.nextOffset) : NaN;
        }
        points = collected;
        aggregated = Boolean(payload?.grid);
        // Une route joignable donnes les points ; le relevé pays n'a plus lieu.
        staticCountries = [];
        // Une route qui répond sans JSON — un site publié sans serveur rend sa
        // page — ne donne aucun point : le relevé publié prend alors sa place.
        if (!points.length) {
          const fallback = await loadStaticSnapshot();
          if (fallback) {
            points = fallback.points;
            aggregated = fallback.maille;
            staticCountries = fallback.countries || [];
          }
        }
        error = null;
        statusMessage = points.length || staticCountries.length ? LOADED : EMPTY;
      } catch (loadError) {
        const fallback = await loadStaticSnapshot();
        if (fallback) {
          points = fallback.points;
          aggregated = fallback.maille;
          staticCountries = fallback.countries || [];
          error = null;
          statusMessage = points.length || staticCountries.length ? LOADED : EMPTY;
        } else {
          points = [];
          error = loadError;
          statusMessage = UNAVAILABLE;
        }
      } finally {
        lastUpdate = Date.now();
        inflight = null;
      }
      // Le défaut est le pays colorié ; les points restent une option.
      await applyChoropleth();
      await render();
      return true;
    })();
    return inflight;
  }

  return {
    id: config.id,
    name: config.label,
    icon: config.icon,
    // The panel groups indicators by domain instead of dumping fifty rows
    // under "Other layers". These are display metadata, not map data.
    panelGroup: config.panelGroup,
    panelGroupOrder: config.panelGroupOrder,
    source: config.source,
    updateInterval: 24 * 60 * 60 * 1000,

    getSourceAvailability() {
      return { available: true, source: config.id, reason: null };
    },

    init(nextViewer) {
      viewer = nextViewer;
      collection = new Cesium.PointPrimitiveCollection();
      collection.show = false;
      viewer.scene.primitives.add(collection);
      overlayHost.setVisible(overlaySourceId, false);
      activeLevel = targetLevel();
      cameraListener = () => {
        updateLevel();
        scheduleReload();
      };
      viewer.camera.changed.addEventListener(cameraListener);
    },

    enable() {
      enabled = true;
      if (collection) collection.show = true;
      if (choroplethSource) choroplethSource.show = true;
      overlayHost.setVisible(overlaySourceId, true);
      render();
      void load();
      return true;
    },

    disable() {
      enabled = false;
      if (collection) collection.show = false;
      if (collection) collection.removeAll();
      if (choroplethSource) choroplethSource.show = false;
      overlayHost.clearSource(overlaySourceId);
      overlayHost.setVisible(overlaySourceId, false);
      return true;
    },

    async update() {
      if (!enabled) return true;
      return load();
    },

    destroy() {
      enabled = false;
      if (reloadTimer) {
        clearTimeout(reloadTimer);
        reloadTimer = null;
      }
      if (cameraListener && viewer?.camera?.changed) {
        viewer.camera.changed.removeEventListener(cameraListener);
      }
      cameraListener = null;
      points = [];
      choropleth = null;
      choroplethShapes = new Map();
      overlayHost.clearSource(overlaySourceId);
      overlayHost.setVisible(overlaySourceId, false);
      if (choroplethSource && viewer) {
        try {
          viewer.dataSources.remove(choroplethSource, true);
        } catch {
          // The data source may already be torn down with the page.
        }
      }
      choroplethSource = null;
      if (collection && viewer) {
        try {
          viewer.scene.primitives.remove(collection);
        } catch {
          // The scene may already be torn down with the page.
        }
      }
      collection = null;
      viewer = null;
    },

    getPoints() {
      return points.slice();
    },

    /** `auto` (défaut) : pays colorié dès qu'une jointure existe. */
    getParams() {
      return { renderMode };
    },

    setParams(params = {}) {
      const mode = params.renderMode || params.mode;
      if (['auto', 'choropleth', 'points'].includes(mode)) renderMode = mode;
      void render();
      return this.getParams();
    },

    /** La légende chiffrée : bornes, unité, couverture, provenance. */
    getChoroplethLegend() {
      if (effectiveRenderMode() === 'heat') return heatLegend();
      return choroplethLegend(choropleth);
    },

    /** Ce que la scène contient réellement pour cette couche, après rendu. */
    getRenderStats() {
      const mode = effectiveRenderMode();
      const drawn =
        mode === 'choropleth' || mode === 'heat'
          ? (choroplethSource?.entities?.values.length ?? 0)
          : collection
            ? collection.length
            : 0;
      return {
        label: config.label,
        color: config.color,
        points: points.length,
        visiblePoints: visiblePoints().length,
        drawn,
        mode,
        countries: mode === 'choropleth' ? (choropleth?.covered ?? 0) : 0,
        aggregated,
        visible: Boolean(
          enabled && (mode === 'choropleth' ? choroplethSource?.show : collection?.show),
        ),
        activeLevel,
        levels: config.levelList || [],
        estimated: points.filter((point) => point.positionEstimated === true)
          .length,
      };
    },

    getStats() {
      const categories = atlasCategoryCounts(points);
      const mode = effectiveRenderMode();
      const drawn =
        mode === 'choropleth' || mode === 'heat'
          ? (choroplethSource?.entities?.values.length ?? 0)
          : collection
            ? collection.length
            : 0;
      return {
        count: points.length,
        points: points.length,
        stored: points.length,
        drawn,
        renderMode: mode,
        categories,
        categoryCount: Object.keys(categories).length,
        country: config.country,
        area: config.area,
        theme: config.theme,
        // Une entrée par pays publié : couleur, valeur, classe, annexe lisible.
        choropleth: choropleth
          ? {
              ok: choropleth.ok,
              method: choropleth.method,
              geometry: choropleth.geometry,
              covered: choropleth.covered,
              missing: choropleth.missing,
              missingCodes: choropleth.missingCodes,
              min: choropleth.min,
              max: choropleth.max,
              unit: choropleth.unit,
              thresholds: choropleth.thresholds,
              buckets: choropleth.buckets,
              pointsUsed: choropleth.pointsUsed,
              pointsWithoutCountry: choropleth.pointsWithoutCountry,
              reading: choropleth.reading,
              provenance: choropleth.provenance,
              legend: choroplethLegend(choropleth),
            }
          : null,
        lastUpdate,
        error: error ? error.message : null,
        statusMessage,
      };
    },

    getAnalystRecords(maxCount = Infinity) {
      if (!enabled) return [];
      const rows = Number.isFinite(maxCount) ? points.slice(0, maxCount) : points;
      return rows.map((point) => ({ ...point }));
    },
  };
}
