/**
 * La couche « champ » : quatre rendus sur un champ, deux variables.
 *
 * Le champ vient du proxy de vent du site (`/api/wind`, GFS de la NOAA,
 * domaine public des États-Unis). Il est lu une seule fois par ouverture, avec
 * la température à 2 m en même temps ; les rendus travaillent ensuite sur ce
 * champ, sans nouvelle lecture.
 *
 * Vent : des flèches, des particules, des isolignes de vitesse et des aires
 * pleines. Température : des isolignes et des aires seulement, parce qu'un
 * scalaire n'a pas de direction à montrer.
 *
 * Aucun shader, aucune dépendance : les flèches et les isolignes sont des
 * polylignes, les particules des points, les aires des rectangles, et
 * l'échantillonnage du champ est bilinéaire.
 */
import * as Cesium from 'cesium';
import { createWindSource } from '../wind/source.js';
import { msg } from '../../i18n/marker.js';

const EMPTY = 'Aucun nœud lu pour le moment.';
const LOADED = 'Champ chargé';
const UNAVAILABLE = 'Champ indisponible';
const FLAT = 'Champ sans variation : aucune isoligne à tracer.';
const FLAT_AREAS =
  'Champ sans variation : une seule couleur couvre tout le globe.';

/** Le nombre de particules par défaut. */
export const PARTICLE_COUNT = 400;

/** La durée de vie d'une particule, en millisecondes. */
export const PARTICLE_LIFE_MS = 9000;

/** Le pas d'animation, en millisecondes. */
export const PARTICLE_STEP_MS = 120;

/** Une flèche mesure `speed * ARROW_DEG_PER_MS` degrés, bornée. */
export const ARROW_DEG_PER_MS = 0.35;

/** Le nombre de nœuds dessinés au plus, pour rester fluide. */
export const MAX_ARROW_NODES = 2400;

/** Le nombre de segments d'isoligne dessinés au plus. */
export const MAX_CONTOUR_SEGMENTS = 2500;

/** Le nombre de cases pleines dessinées au plus. */
export const MAX_AREA_CELLS = 120;

/** Les deux variables et leurs rendus. */
export const VARIABLES = Object.freeze({
  vent: Object.freeze({
    id: 'vent',
    label: msg('Vent'),
    unit: 'm/s',
    interval: 5,
    defaultRender: 'fleches',
    renders: Object.freeze(['fleches', 'particules', 'isolignes', 'aires']),
  }),
  temperature: Object.freeze({
    id: 'temperature',
    label: msg('Température'),
    unit: '°C',
    interval: 5,
    defaultRender: 'isolignes',
    renders: Object.freeze(['isolignes', 'aires']),
  }),
  // 4 hPa : l'écart des isobares des cartes météo. À 5, les lignes ne tombent
  // pas sur les valeurs rondes (1000, 1004, 1008) et une dépression se lit mal.
  pressure: Object.freeze({
    id: 'pressure',
    label: msg('Pression'),
    unit: 'hPa',
    interval: 4,
    defaultRender: 'isolignes',
    renders: Object.freeze(['isolignes', 'aires']),
  }),
});

/** La palette des aires, du plus bas au plus haut. */
const PALETTE = [
  '#1f4e9c',
  '#2a8cbf',
  '#5fbf8f',
  '#e8d24a',
  '#e08b3a',
  '#c0392b',
];

function wrapLon(lon) {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

/** Les valeurs d'une variable, nœud par nœud. */
export function valuesOf(field, variable = 'vent') {
  if (!field) return null;
  if (variable === 'temperature') return field.scalar || null;
  if (variable === 'pressure') return field.pressure || null;
  const count = field.nx * field.ny;
  const out = new Float32Array(count);
  for (let index = 0; index < count; index += 1)
    out[index] = Math.hypot(field.u[index] || 0, field.v[index] || 0);
  return out;
}

/** Le minimum et le maximum d'un champ, lus une fois. */
export function scaleOf(values) {
  if (!values || !values.length) return null;
  let min = Infinity;
  let max = -Infinity;
  for (const value of values) {
    if (!Number.isFinite(value)) continue;
    if (value < min) min = value;
    if (value > max) max = value;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  return { min, max, span: max - min, flat: max - min < 1e-6 };
}

/** Échantillonne le champ au point (lon, lat) : vent bilinéaire, en m/s. */
export function sampleField(field, lon, lat) {
  if (!field || !field.nx || !field.ny) return null;
  const { nx, ny, lo1, la1, dx, dy, u, v } = field;
  const x = (((wrapLon(lon) - lo1) / dx) % nx + nx) % nx;
  const y = Math.max(0, Math.min(ny - 1, (la1 - lat) / dy));
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = (x0 + 1) % nx;
  const y1 = Math.min(ny - 1, y0 + 1);
  const fx = x - x0;
  const fy = y - y0;
  const at = (array, column, row) => array[row * nx + column] || 0;
  const mix = (array) =>
    at(array, x0, y0) * (1 - fx) * (1 - fy) +
    at(array, x1, y0) * fx * (1 - fy) +
    at(array, x0, y1) * (1 - fx) * fy +
    at(array, x1, y1) * fx * fy;
  return { u: mix(u), v: mix(v) };
}

/** Les niveaux d'isolignes : des multiples de l'intervalle, dans le champ. */
export function contourLevels(scale, interval) {
  if (!scale || scale.flat) return [];
  const step = Number(interval) > 0 ? Number(interval) : 1;
  const levels = [];
  const first = Math.ceil(scale.min / step) * step;
  for (let level = first; level < scale.max; level += step)
    levels.push(Number(level.toFixed(6)));
  return levels;
}

/**
 * Les segments d'une isoligne, par marching squares.
 *
 * Chaque segment est `[lon1, lat1, lon2, lat2]` : une ligne entre deux bords
 * de case, au niveau demandé.
 */
export function contourSegments(field, values, level) {
  const { nx, ny, lo1, la1, dx, dy } = field;
  const segments = [];
  const at = (column, row) => values[row * nx + column];
  for (let row = 0; row < ny - 1; row += 1) {
    for (let column = 0; column < nx - 1; column += 1) {
      const va = at(column, row);
      const vb = at(column + 1, row);
      const vc = at(column + 1, row + 1);
      const vd = at(column, row + 1);
      let mask = 0;
      if (va > level) mask |= 8;
      if (vb > level) mask |= 4;
      if (vc > level) mask |= 2;
      if (vd > level) mask |= 1;
      if (mask === 0 || mask === 15) continue;
      const lon0 = lo1 + column * dx;
      const lon1 = lon0 + dx;
      const lat0 = la1 - row * dy;
      const lat1 = lat0 - dy;
      const cut = (first, second, lonA, latA, lonB, latB) => {
        const span = second - first;
        const t = Math.abs(span) < 1e-9 ? 0.5 : (level - first) / span;
        return [lonA + (lonB - lonA) * t, latA + (latB - latA) * t];
      };
      const top = cut(va, vb, lon0, lat0, lon1, lat0);
      const right = cut(vb, vc, lon1, lat0, lon1, lat1);
      const bottom = cut(vd, vc, lon0, lat1, lon1, lat1);
      const left = cut(va, vd, lon0, lat0, lon0, lat1);
      const pairs = {
        1: [left, bottom],
        2: [bottom, right],
        3: [left, right],
        4: [top, right],
        6: [top, bottom],
        7: [left, top],
        8: [top, left],
        9: [top, bottom],
        11: [top, right],
        12: [left, right],
        13: [bottom, right],
        14: [left, bottom],
        5: [left, top, bottom, right],
        10: [top, left, right, bottom],
      }[mask];
      if (!pairs) continue;
      if (pairs.length === 2) {
        segments.push([pairs[0][0], pairs[0][1], pairs[1][0], pairs[1][1]]);
      } else {
        // Selle : le centre décide de l'appariement.
        const centre = (va + vb + vc + vd) / 4;
        if (centre > level) {
          segments.push([pairs[0][0], pairs[0][1], pairs[1][0], pairs[1][1]]);
          segments.push([pairs[2][0], pairs[2][1], pairs[3][0], pairs[3][1]]);
        } else {
          segments.push([pairs[0][0], pairs[0][1], pairs[3][0], pairs[3][1]]);
          segments.push([pairs[2][0], pairs[2][1], pairs[1][0], pairs[1][1]]);
        }
      }
    }
  }
  return segments;
}

/** La couleur d'une bande, du bleu au rouge. */
export function bandColor(band, bands) {
  if (!(bands > 1)) return PALETTE[0];
  const position = Math.max(0, Math.min(1, band / (bands - 1)));
  return PALETTE[Math.round(position * (PALETTE.length - 1))];
}

/**
 * @param {{source?: {getSnapshot: Function}, particleCount?: number,
 *   now?: () => number, setTimer?: Function, clearTimer?: Function,
 *   createArrows?: Function, createParticles?: Function,
 *   createLines?: Function, createAreas?: Function,
 *   materialFor?: Function}} [options]
 */
export function createWindFieldLayer({
  source = createWindSource(),
  particleCount = PARTICLE_COUNT,
  now = () => Date.now(),
  setTimer = setInterval,
  clearTimer = clearInterval,
  // Les collections sont injectables : un test les remplace par un
  // enregistreur, sans canvas ni contexte WebGL.
  createArrows = () => new Cesium.PolylineCollection(),
  createParticles = () => new Cesium.PointPrimitiveCollection(),
  createLines = () => new Cesium.PolylineCollection(),
  createAreas = () => new Cesium.PrimitiveCollection(),
  materialFor = (color) => Cesium.Material.fromType('Color', { color }),
  // Une case pleine : un rectangle sur l'ellipsoïde, une matière par bande.
  createAreaPrimitive = (rectangle, material) =>
    new Cesium.Primitive({
      geometryInstances: new Cesium.GeometryInstance({
        geometry: new Cesium.RectangleGeometry({
          rectangle,
          vertexFormat: Cesium.EllipsoidSurfaceAppearance.VERTEX_FORMAT,
        }),
      }),
      appearance: new Cesium.EllipsoidSurfaceAppearance({
        material,
        aboveGround: false,
      }),
      asynchronous: false,
    }),
} = {}) {
  let viewer = null;
  let arrows = null;
  let particles = null;
  let lines = null;
  let areas = null;
  let field = null;
  let manifest = null;
  let enabled = false;
  let renderMode = 'fleches';
  let variable = 'vent';
  let interval = null;
  let error = null;
  let loading = false;
  let statusMessage = EMPTY;
  let renderNote = null;
  let inflight = null;
  let timer = null;
  let cloud = [];

  function nodeCount() {
    return field ? field.nx * field.ny : 0;
  }

  function activeVariables() {
    const list = [VARIABLES.vent];
    if (field?.scalar) list.push(VARIABLES.temperature);
    if (field?.pressure) list.push(VARIABLES.pressure);
    return list;
  }

  function currentVariable() {
    return VARIABLES[variable] && field ? VARIABLES[variable] : VARIABLES.vent;
  }

  function currentInterval() {
    if (Number(interval) > 0) return Number(interval);
    return currentVariable().interval;
  }

  function currentValues() {
    return field ? valuesOf(field, currentVariable().id) : null;
  }

  function currentScale() {
    return scaleOf(currentValues());
  }

  function clearArrows() {
    if (arrows) arrows.removeAll();
  }

  function clearParticles() {
    if (particles) particles.removeAll();
    cloud = [];
  }

  function clearLines() {
    if (lines) lines.removeAll();
  }

  function clearAreas() {
    if (areas) areas.removeAll();
  }

  /** Une flèche par nœud : la queue au nœud, la pointe dans le sens du vent. */
  function renderArrows() {
    clearArrows();
    if (!arrows || !field) return;
    const total = nodeCount();
    const stride = Math.max(1, Math.ceil(total / MAX_ARROW_NODES));
    for (let index = 0; index < total; index += stride) {
      const column = index % field.nx;
      const row = Math.floor(index / field.nx);
      const lon = field.lo1 + column * field.dx;
      const lat = field.la1 - row * field.dy;
      const u = field.u[index] || 0;
      const v = field.v[index] || 0;
      const speed = Math.hypot(u, v);
      if (!Number.isFinite(speed) || speed <= 0) continue;
      const length = Math.min(12, Math.max(0.4, speed * ARROW_DEG_PER_MS));
      const tipLon = wrapLon(lon + (u / speed) * length);
      const tipLat = Math.max(-89, Math.min(89, lat + (v / speed) * length));
      arrows.add({
        positions: Cesium.Cartesian3.fromDegreesArray([
          lon,
          lat,
          tipLon,
          tipLat,
        ]),
        width: 1 + Math.min(3, speed / 10),
        material: materialFor(
          Cesium.Color.fromCssColorString('#7fd8ff').withAlpha(0.85),
        ),
        id: { node: index, speed },
      });
    }
  }

  function spawnParticle() {
    return {
      lon: Math.random() * 360 - 180,
      lat: Math.random() * 140 - 70,
      age: 0,
    };
  }

  function renderParticles() {
    clearParticles();
    if (!particles || !field) return;
    for (let index = 0; index < particleCount; index += 1) {
      const particle = spawnParticle();
      cloud.push(particle);
      particles.add({
        position: Cesium.Cartesian3.fromDegrees(particle.lon, particle.lat),
        pixelSize: 2.5,
        color: Cesium.Color.WHITE.withAlpha(0.85),
        id: particle,
      });
    }
  }

  /** Un pas d'animation : chaque particule suit le champ, puis se renouvelle. */
  function stepParticles(deltaMs = PARTICLE_STEP_MS) {
    if (!particles || !field) return 0;
    let moved = 0;
    for (let index = 0; index < cloud.length; index += 1) {
      const particle = cloud[index];
      particle.age += deltaMs;
      const wind = sampleField(field, particle.lon, particle.lat);
      if (!wind || particle.age > PARTICLE_LIFE_MS) {
        const fresh = spawnParticle();
        particle.lon = fresh.lon;
        particle.lat = fresh.lat;
        particle.age = 0;
      } else {
        // 1 m/s ≈ 0,0009° par seconde, accéléré pour rester lisible.
        const seconds = deltaMs / 1000;
        particle.lon = wrapLon(particle.lon + wind.u * seconds * 0.05);
        particle.lat = Math.max(
          -85,
          Math.min(85, particle.lat + wind.v * seconds * 0.05),
        );
        moved += 1;
      }
      const primitive = particles.get(index);
      if (primitive)
        primitive.position = Cesium.Cartesian3.fromDegrees(
          particle.lon,
          particle.lat,
        );
    }
    return moved;
  }

  /** Une isoligne par segment : la couleur du niveau, l'intervalle dit à côté. */
  function renderIsolines() {
    clearLines();
    renderNote = null;
    if (!lines || !field) return;
    const values = currentValues();
    const scale = scaleOf(values);
    if (!scale) {
      renderNote = EMPTY;
      return;
    }
    if (scale.flat) {
      renderNote = FLAT;
      return;
    }
    const step = currentInterval();
    const levels = contourLevels(scale, step);
    let drawn = 0;
    for (const level of levels) {
      const segments = contourSegments(field, values, level);
      const position = (level - scale.min) / (scale.span || 1);
      const color = Cesium.Color.fromCssColorString(bandColor(position, 1));
      for (const segment of segments) {
        if (drawn >= MAX_CONTOUR_SEGMENTS) break;
        lines.add({
          positions: Cesium.Cartesian3.fromDegreesArray(segment),
          width: 1.5,
          material: materialFor(color.withAlpha(0.9)),
          id: { level },
        });
        drawn += 1;
      }
      if (drawn >= MAX_CONTOUR_SEGMENTS) break;
    }
    renderNote =
      drawn > 0
        ? `${levels.length} isolignes toutes les ${step} ${currentVariable().unit} · ${drawn} segments`
        : FLAT;
  }

  /** Une aire pleine par case : la couleur suit la bande, du bleu au rouge. */
  function renderAreas() {
    clearAreas();
    renderNote = null;
    if (!areas || !field) return;
    const values = currentValues();
    const scale = scaleOf(values);
    if (!scale) {
      renderNote = EMPTY;
      return;
    }
    const step = currentInterval();
    const bands = Math.max(1, Math.ceil((scale.span || 0) / step) + 1);
    const materials = new Map();
    const total = (field.nx - 1) * (field.ny - 1);
    // Des cases à peu près carrées : la racine du rapport garde une carte
    // lisible plutôt qu'une colonne tous les 500 degrés.
    const stride = Math.max(
      1,
      Math.round(Math.sqrt(total / MAX_AREA_CELLS)),
    );
    let drawn = 0;
    for (let index = 0; index < total; index += stride) {
      const column = index % (field.nx - 1);
      const row = Math.floor(index / (field.nx - 1));
      const value = values[row * field.nx + column];
      if (!Number.isFinite(value)) continue;
      const band = Math.max(
        0,
        Math.min(bands - 1, Math.floor((value - scale.min) / step)),
      );
      const lon0 = field.lo1 + column * field.dx;
      const lat0 = field.la1 - row * field.dy;
      // La case couvre `stride` mailles ; elle ne passe pas le 180e méridien.
      const east = Math.min(lon0 + field.dx * stride, 180);
      const south = Math.max(lat0 - field.dy * stride, -90);
      if (east <= lon0 || south >= lat0) continue;
      // Une matière par bande, partagée par toutes ses cases : une seule
      // toile par couleur, pas une par case.
      let material = materials.get(band);
      if (!material) {
        material = materialFor(
          Cesium.Color.fromCssColorString(bandColor(band, bands)).withAlpha(
            0.55,
          ),
        );
        materials.set(band, material);
      }
      areas.add(
        createAreaPrimitive(
          Cesium.Rectangle.fromDegrees(lon0, south, east, lat0),
          material,
        ),
      );
      drawn += 1;
    }
    const cellDeg = field.dx * stride;
    if (scale.flat) renderNote = FLAT_AREAS;
    else
      renderNote = `${bands} bandes de ${step} ${currentVariable().unit} · ${drawn} cases de ${Number(cellDeg.toFixed(1))}°`;
  }

  function render() {
    if (!arrows || !particles || !lines || !areas) return;
    // Une note appartient au rendu qui l'a écrite : le suivant la remplace.
    renderNote = null;
    const showArrows = enabled && renderMode === 'fleches';
    const showParticles = enabled && renderMode === 'particules';
    const showLines = enabled && renderMode === 'isolignes';
    const showAreas = enabled && renderMode === 'aires';
    arrows.show = showArrows;
    particles.show = showParticles;
    if (lines) lines.show = showLines;
    if (areas) areas.show = showAreas;
    if (!showArrows) clearArrows();
    if (!showParticles) clearParticles();
    if (!showLines) clearLines();
    if (!showAreas) clearAreas();
    if (showArrows) renderArrows();
    if (showParticles) renderParticles();
    if (showLines) renderIsolines();
    if (showAreas) renderAreas();
  }

  function stopTimer() {
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
  }

  function startTimer() {
    stopTimer();
    if (!enabled || renderMode !== 'particules') return;
    timer = setTimer(() => stepParticles(PARTICLE_STEP_MS), PARTICLE_STEP_MS);
    // Sous Node (tests), un minuteur actif retiendrait le processus.
    if (timer && typeof timer.unref === 'function') timer.unref();
  }

  async function load() {
    if (field) return true;
    if (inflight) return inflight;
    loading = true;
    inflight = (async () => {
      try {
        // Une seule lecture : le vent et la température à 2 m arrivent ensemble.
        let snapshot = null;
        try {
          snapshot = await source.getSnapshot({
            model: 'gfs',
            overlay: 'temperature',
            withPressure: true,
          });
        } catch {
          snapshot = await source.getSnapshot({ model: 'gfs' });
        }
        // La source rend le manifeste, la géométrie sous `grid`, `u` et `v` à
        // plat, et la température sous `scalar.values`.
        manifest = snapshot || null;
        const meta = snapshot?.grid || null;
        if (!meta || !meta.nx || !meta.ny || !snapshot.u || !snapshot.v) {
          field = null;
          error = new Error(manifest?.reason || 'champ vide');
          statusMessage = UNAVAILABLE;
          return false;
        }
        field = {
          nx: meta.nx,
          ny: meta.ny,
          lo1: meta.lo1,
          la1: meta.la1,
          dx: meta.dx,
          dy: meta.dy,
          u: snapshot.u,
          v: snapshot.v,
          scalar: snapshot.scalar?.values || null,
          pressure: snapshot.pressure?.values || null,
        };
        error = null;
        statusMessage = LOADED;
        render();
        return true;
      } catch (loadError) {
        field = null;
        error = loadError;
        statusMessage = UNAVAILABLE;
        return false;
      } finally {
        loading = false;
        inflight = null;
      }
    })();
    return inflight;
  }

  return {
    id: 'wind-field',
    name: 'Champ de vent',
    icon: 'air',
    source: 'NOAA NCEP GFS (domaine public)',
    updateInterval: 6 * 60 * 60 * 1000,

    init(nextViewer) {
      viewer = nextViewer;
      arrows = createArrows();
      particles = createParticles();
      lines = createLines();
      areas = createAreas();
      for (const collection of [arrows, particles, lines, areas])
        collection.show = false;
      viewer.scene.primitives.add(arrows);
      viewer.scene.primitives.add(particles);
      viewer.scene.primitives.add(lines);
      viewer.scene.primitives.add(areas);
    },

    enable() {
      enabled = true;
      void load().then(() => {
        render();
        startTimer();
      });
      return true;
    },

    disable() {
      enabled = false;
      stopTimer();
      clearArrows();
      clearParticles();
      clearLines();
      clearAreas();
      for (const collection of [arrows, particles, lines, areas])
        if (collection) collection.show = false;
      return true;
    },

    async update() {
      if (!enabled) return true;
      return load();
    },

    setParams(params = {}) {
      const nextVariable = String(params?.variable || '').trim();
      if (nextVariable && VARIABLES[nextVariable] && nextVariable !== variable) {
        variable = nextVariable;
        // Chaque variable reprend l'intervalle qui se lit pour elle (4 hPa).
        interval = null;
        const allowed = currentVariable().renders;
        if (!allowed.includes(renderMode))
          renderMode = currentVariable().defaultRender || allowed[0];
      }
      const nextInterval = Number(params?.interval);
      if (Number.isFinite(nextInterval) && nextInterval > 0)
        interval = nextInterval;
      const nextRender = String(params?.render || '').trim();
      if (
        nextRender &&
        nextRender !== renderMode &&
        currentVariable().renders.includes(nextRender)
      )
        renderMode = nextRender;
      render();
      startTimer();
    },

    getParams() {
      return {
        render: renderMode,
        variable,
        interval: currentInterval(),
      };
    },

    /** Un pas d'animation, appelé par le minuteur ou par un test. */
    step(deltaMs = PARTICLE_STEP_MS) {
      return stepParticles(deltaMs);
    },

    getRenderStats() {
      const collection = {
        fleches: arrows,
        particules: particles,
        isolignes: lines,
        aires: areas,
      }[renderMode];
      const scale = field ? currentScale() : null;
      return {
        label: msg('Champ'),
        mode: renderMode,
        variable,
        unit: currentVariable().unit,
        interval: currentInterval(),
        nodes: nodeCount(),
        drawn: collection?.length || 0,
        visible: Boolean(enabled && collection?.show),
        scale: scale
          ? { min: scale.min, max: scale.max, flat: scale.flat }
          : null,
        note: renderNote,
        // La provenance sort du champ lu, pas d'une constante recopiée.
        source: manifest?.model
          ? `NOAA NCEP ${String(manifest.model).toUpperCase()}`
          : null,
        resolution: field ? `${field.dx}° × ${field.dy}°` : null,
        cycle: manifest?.cycle?.runIso || null,
        validTime: manifest?.cycle?.validIso || null,
        licence:
          'Domaine public des États-Unis (NOAA/NCEP GFS) · IFS ECMWF sous CC BY 4.0',
        variables: activeVariables().map((entry) => ({
          id: entry.id,
          label: entry.label,
          unit: entry.unit,
          interval: entry.interval,
          defaultRender: entry.defaultRender,
          renders: [...entry.renders],
        })),
      };
    },

    getStats() {
      return {
        count: nodeCount(),
        unit: currentVariable().unit,
        mode: renderMode,
        variable,
        interval: currentInterval(),
        resolution: field ? `${field.dx}° × ${field.dy}°` : null,
        cycle: manifest?.cycle?.runIso || null,
        validTime: manifest?.cycle?.validIso || null,
        error: error ? error.message : null,
        statusMessage,
        note: renderNote,
        loading,
      };
    },

    destroy() {
      stopTimer();
      enabled = false;
      clearArrows();
      clearParticles();
      clearLines();
      clearAreas();
      if (viewer) {
        for (const collection of [arrows, particles, lines, areas]) {
          if (!collection) continue;
          try {
            viewer.scene.primitives.remove(collection);
          } catch {
            // La scène peut déjà être démontée avec la page.
          }
        }
      }
      arrows = null;
      particles = null;
      lines = null;
      areas = null;
      viewer = null;
      field = null;
    },
  };
}
