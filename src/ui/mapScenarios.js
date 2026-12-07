/**
 * Map scenarios: named readings of the map.
 *
 * A scenario selects the layers that carry one representation (points, a
 * density grid, a route, a comparison, coverage or open data) and configures
 * the study those layers must show. Layer modules keep ownership of geometry
 * and data; a scenario only asks the manager for visibility and passes the
 * study values the panel already holds.
 *
 * The catalog is the extension point. A future layer extension registers its
 * own reading with `register`; ids, representations and layer declarations are
 * validated here, so a scenario cannot silently name an unknown reading or
 * duplicate another one.
 *
 * @module ui/mapScenarios
 */
import { msg } from '../i18n/marker.js';

/** The representations a scenario may select. */
export const MAP_SCENARIO_REPRESENTATIONS = Object.freeze([
  'points',
  'heatmap',
  'routes',
  'comparison',
  'coverage',
]);

const REPRESENTATIONS = new Set(MAP_SCENARIO_REPRESENTATIONS);
const ID = /^[a-z0-9][a-z0-9-]{1,63}$/;

// The layers these scenarios share. Selecting one reading releases the others
// so two representations never describe the same territory at once.
const MARKET_LAYER_IDS = Object.freeze([
  'business-intel',
  'market-cells',
  'market-reference',
  'market-routes',
  'register-coverage',
  'macro',
  'gdp',
]);

const releaseOthers = (layerId) =>
  MARKET_LAYER_IDS.filter((candidate) => candidate !== layerId);

const freezeScenario = (entry) =>
  Object.freeze({
    ...entry,
    layers: Object.freeze(
      entry.layers.map((layer) => Object.freeze({ ...layer })),
    ),
    release: Object.freeze([...(entry.release || [])]),
  });

const BUILTIN_MAP_SCENARIOS = Object.freeze([
  freezeScenario({
    id: 'market-points',
    label: msg('Business Intelligence'),
    representation: 'points',
    layers: [{ id: 'business-intel' }],
    release: releaseOthers('business-intel'),
  }),
  freezeScenario({
    id: 'density',
    label: msg('Density / heatmap'),
    representation: 'heatmap',
    layers: [
      {
        id: 'market-cells',
        configure: (layer, study) =>
          layer?.setStudy?.({
            cellKm: study.cellKm,
            sector: study.sector,
          }),
      },
    ],
    release: releaseOthers('market-cells'),
  }),
  freezeScenario({
    id: 'routes',
    label: msg('Conquest route'),
    representation: 'routes',
    layers: [
      {
        id: 'market-routes',
        configure: (layer, study) =>
          layer?.setStudy?.({
            city: study.city,
            sector: study.sector,
            speedKmH: study.speedKmH,
          }),
      },
    ],
    release: releaseOthers('market-routes'),
  }),
  freezeScenario({
    id: 'reference',
    label: msg('Market vs population'),
    representation: 'comparison',
    layers: [
      {
        id: 'market-reference',
        configure: (layer, study) =>
          layer?.setStudy?.({
            weight: study.weight,
            sector: study.sector,
          }),
      },
    ],
    release: releaseOthers('market-reference'),
  }),
  freezeScenario({
    id: 'coverage',
    label: msg('Register coverage'),
    representation: 'coverage',
    layers: [{ id: 'register-coverage' }],
    release: releaseOthers('register-coverage'),
  }),
  freezeScenario({
    id: 'macro-points',
    label: msg('Macro Data'),
    representation: 'points',
    layers: [{ id: 'macro' }],
    release: releaseOthers('macro'),
  }),
  freezeScenario({
    id: 'gdp-points',
    label: msg('PIB'),
    representation: 'points',
    layers: [{ id: 'gdp' }],
    release: releaseOthers('gdp'),
  }),
]);

function checkedScenario(entry) {
  if (!entry || typeof entry !== 'object')
    throw new TypeError('A map scenario must be an object');
  const id = String(entry.id || '').trim();
  if (!ID.test(id)) throw new TypeError(`Invalid map scenario id: ${id}`);
  if (!REPRESENTATIONS.has(entry.representation))
    throw new TypeError(
      `Unknown representation for ${id}: ${entry.representation}`,
    );
  const label = String(entry.label || '').trim();
  if (!label) throw new TypeError(`Map scenario ${id} must declare a label`);
  if (!Array.isArray(entry.layers) || !entry.layers.length)
    throw new TypeError(`Map scenario ${id} must select at least one layer`);

  const layerIds = new Set();
  const layers = entry.layers.map((layer) => {
    const layerId = String(layer?.id || '').trim();
    if (!ID.test(layerId))
      throw new TypeError(`Invalid layer id in ${id}: ${layerId}`);
    if (layerIds.has(layerId))
      throw new TypeError(`Duplicate layer in ${id}: ${layerId}`);
    if (layer.configure != null && typeof layer.configure !== 'function')
      throw new TypeError(`Layer ${layerId} in ${id} must use configure()`);
    layerIds.add(layerId);
    return { ...layer, id: layerId };
  });

  const release = Array.isArray(entry.release) ? entry.release : [];
  for (const layerId of release) {
    if (!ID.test(String(layerId || '').trim()))
      throw new TypeError(`Invalid release layer in ${id}: ${layerId}`);
    if (layerIds.has(layerId))
      throw new TypeError(
        `Scenario ${id} both enables and releases ${layerId}`,
      );
  }

  return freezeScenario({
    ...entry,
    id,
    label,
    layers,
    release: release.map((layerId) => String(layerId).trim()),
  });
}

/** Normalize the panel's current study values once, before each scenario. */
function studyContext(context = {}) {
  return {
    cellKm: Number(context.cellKm) > 0 ? Number(context.cellKm) : 2,
    sector: context.sector ? String(context.sector) : null,
    weight: context.weight === 'gdp' ? 'gdp' : 'population',
    city: context.city ? String(context.city) : null,
    speedKmH: Number(context.speedKmH) > 0 ? Number(context.speedKmH) : 40,
  };
}

/**
 * Turn one scenario on: release its conflicting readings, then enable and
 * configure each layer it selects. A missing layer or a refused enable is
 * reported, never hidden; the other layers still apply.
 */
export async function applyMapScenario(scenario, manager, context = {}) {
  if (!scenario) throw new TypeError('A map scenario is required');
  if (!manager?.setEnabled || !(manager.layers instanceof Map))
    throw new TypeError('A layer manager is required');
  const study = studyContext(context);
  const applied = [];
  const released = [];
  const missing = [];
  const failed = [];
  const releaseFailed = [];

  for (const layerId of scenario.release) {
    if (!manager.layers.has(layerId)) continue;
    try {
      await manager.setEnabled(layerId, false, { origin: 'scenario' });
      released.push(layerId);
    } catch (error) {
      releaseFailed.push({ id: layerId, reason: error?.message || 'failed' });
    }
  }

  for (const spec of scenario.layers) {
    if (!manager.layers.has(spec.id)) {
      missing.push(spec.id);
      continue;
    }
    try {
      const enabled = await manager.setEnabled(spec.id, true, {
        origin: 'scenario',
      });
      if (!enabled) {
        failed.push({ id: spec.id, reason: 'unavailable' });
        continue;
      }
      await spec.configure?.(manager.layers.get(spec.id)?.module, study);
      applied.push(spec.id);
    } catch (error) {
      failed.push({ id: spec.id, reason: error?.message || 'failed' });
    }
  }

  return {
    scenario: scenario.id,
    applied,
    released,
    missing,
    failed,
    releaseFailed,
    ok:
      missing.length === 0 && failed.length === 0 && releaseFailed.length === 0,
  };
}

/** Turn one scenario off without re-enabling the readings it released. */
export async function deactivateMapScenario(scenario, manager) {
  if (!scenario) throw new TypeError('A map scenario is required');
  if (!manager?.setEnabled || !(manager.layers instanceof Map))
    throw new TypeError('A layer manager is required');
  const disabled = [];
  const failed = [];
  for (const spec of scenario.layers) {
    if (!manager.layers.has(spec.id)) continue;
    try {
      await manager.setEnabled(spec.id, false, { origin: 'scenario' });
      disabled.push(spec.id);
    } catch (error) {
      failed.push({ id: spec.id, reason: error?.message || 'failed' });
    }
  }
  return { scenario: scenario.id, disabled, failed, ok: failed.length === 0 };
}

/**
 * Build a scenario catalog. The default instance holds the built-in readings;
 * a test or an extension host can start from an empty or partial list.
 */
export function createMapScenarioCatalog({
  scenarios = BUILTIN_MAP_SCENARIOS,
} = {}) {
  const entries = new Map();

  function register(extension) {
    const scenario = checkedScenario(extension);
    if (entries.has(scenario.id))
      throw new Error(`Map scenario already registered: ${scenario.id}`);
    entries.set(scenario.id, scenario);
    return scenario;
  }

  for (const entry of scenarios) register(entry);

  return Object.freeze({
    register,
    get: (id) => entries.get(id) || null,
    list: () => [...entries.values()],
    ids: () => [...entries.keys()],
    apply(id, manager, context) {
      const scenario = entries.get(id);
      if (!scenario) throw new Error(`Unknown map scenario: ${id}`);
      return applyMapScenario(scenario, manager, context);
    },
    deactivate(id, manager) {
      const scenario = entries.get(id);
      if (!scenario) throw new Error(`Unknown map scenario: ${id}`);
      return deactivateMapScenario(scenario, manager);
    },
  });
}

/** The application's built-in scenario catalog. */
export const MAP_SCENARIOS = createMapScenarioCatalog();
