/**
 * La couche « champ de vent » : un champ de vecteurs, deux rendus.
 *
 * Le champ vient du proxy de vent du site (`/api/wind`, GFS de la NOAA,
 * domaine public des États-Unis). Il est lu une seule fois par ouverture ;
 * les deux rendus travaillent ensuite sur ce champ, sans nouvelle lecture.
 *
 * - `fleches` : une flèche par nœud du champ, orientée et dimensionnée par la
 *   vitesse. Une flèche moyenne sur une maille n'est pas un vent local.
 * - `particules` : des particules qui suivent le champ et se renouvellent.
 *
 * Aucun shader, aucune dépendance : les flèches sont des polylignes, les
 * particules des points, et l'échantillonnage du champ est bilinéaire.
 */
import * as Cesium from 'cesium';
import { createWindSource } from '../wind/source.js';

const EMPTY = 'Aucun nœud de vent lu pour le moment.';
const LOADED = 'Champ de vent chargé';
const UNAVAILABLE = 'Champ de vent indisponible';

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

function wrapLon(lon) {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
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

/**
 * @param {{source?: {getSnapshot: Function}, particleCount?: number,
 *   now?: () => number, setTimer?: Function, clearTimer?: Function}} [options]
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
  materialFor = (color) => Cesium.Material.fromType('Color', { color }),
} = {}) {
  let viewer = null;
  let arrows = null;
  let particles = null;
  let field = null;
  let manifest = null;
  let enabled = false;
  let renderMode = 'fleches';
  let error = null;
  let loading = false;
  let statusMessage = EMPTY;
  let inflight = null;
  let timer = null;
  let cloud = [];

  function nodeCount() {
    return field ? field.nx * field.ny : 0;
  }

  function clearArrows() {
    if (arrows) arrows.removeAll();
  }

  function clearParticles() {
    if (particles) particles.removeAll();
    cloud = [];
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

  function render() {
    if (!arrows || !particles) return;
    const showArrows = renderMode === 'fleches';
    arrows.show = Boolean(enabled && showArrows);
    particles.show = Boolean(enabled && !showArrows);
    if (showArrows) {
      clearParticles();
      renderArrows();
    } else {
      clearArrows();
      renderParticles();
    }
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
        // La source rend le manifeste, la géométrie sous `grid`, et les deux
        // composantes à plat : `u` puis `v`, nœud par nœud.
        const snapshot = await source.getSnapshot({ model: 'gfs' });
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
      arrows.show = false;
      particles.show = false;
      viewer.scene.primitives.add(arrows);
      viewer.scene.primitives.add(particles);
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
      if (arrows) arrows.show = false;
      if (particles) particles.show = false;
      return true;
    },

    async update() {
      if (!enabled) return true;
      return load();
    },

    setParams(params = {}) {
      const next = String(params?.render || '').trim();
      if (!next || next === renderMode) return;
      renderMode = next;
      render();
      startTimer();
    },

    getParams() {
      return { render: renderMode };
    },

    /** Un pas d'animation, appelé par le minuteur ou par un test. */
    step(deltaMs = PARTICLE_STEP_MS) {
      return stepParticles(deltaMs);
    },

    getRenderStats() {
      return {
        label: 'Champ de vent',
        mode: renderMode,
        nodes: nodeCount(),
        drawn: renderMode === 'fleches' ? arrows?.length || 0 : particles?.length || 0,
        visible: Boolean(
          enabled && (renderMode === 'fleches' ? arrows?.show : particles?.show),
        ),
      };
    },

    getStats() {
      return {
        count: nodeCount(),
        unit: 'nœuds',
        mode: renderMode,
        resolution: field ? `${field.dx}° × ${field.dy}°` : null,
        cycle: manifest?.cycle?.runIso || null,
        validTime: manifest?.cycle?.validIso || null,
        error: error ? error.message : null,
        statusMessage,
        loading,
      };
    },

    destroy() {
      stopTimer();
      enabled = false;
      clearArrows();
      clearParticles();
      if (viewer) {
        for (const collection of [arrows, particles]) {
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
      viewer = null;
      field = null;
    },
  };
}
