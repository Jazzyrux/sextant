/**
 * A live source as a layer module the application manager can own.
 *
 * `src/data/lifecycle.js` drives every layer through
 * `init(viewer, { signal })`, `enable`, `disable`, `update(viewer, { signal })`,
 * `getStats()` and `destroy()`. The manager also owns the refresh interval, so
 * this module never arms a timer of its own: a second poll loop would double the
 * request rate against sources that rate-limit.
 *
 * The layer draws its own snapshot: collected features become ground-clamped
 * points in a data source named after the layer, so enabling a live layer shows
 * data on the globe instead of only filling a counter. The presentation rules
 * (colour, drawable features, render bound) live in `./render.mjs`.
 */
import * as Cesium from 'cesium';
import { collectSnapshot } from './adapters.mjs';
import {
  BIVARIATE_COLORS,
  BIVARIATE_DENSITY_SIZE,
  bivariateCell,
  bivariateClass,
  bivariateDensityBins,
  bivariateDensityIndex,
  featureDetails,
  featureTitle,
  liveLayerColor,
  liveRenderLimit,
  measureCatalog,
  measureRange,
  measureValue,
  noteLiveLayerActive,
  plottableFeatures,
  quantileBreaks,
} from './render.mjs';
import {
  liveFeatureVisual,
  liveGlyph,
  normalizeLiveDisplayMode,
} from './presentation.mjs';

/**
 * Panel order per family: the layer panel groups rows under the family heading
 * the catalog publishes, so 1 135 live layers arrive sorted instead of in one
 * "Other layers" heap. The numbers sit after the hand-ordered groups (which end
 * at 70) and before the unpositioned bucket (90).
 */
const FAMILY_PANEL_ORDER = Object.freeze({
  'Mobilité terrestre': 10,
  'Maritime et ports': 11,
  'Aviation et logistique': 12,
  'Météo et aléas': 13,
  'Événements et contraintes': 14,
  'Observation terrestre': 15,
  'Énergie et réseaux': 16,
  'Capacités et disponibilités': 17,
});

/**
 * Heat mode paints soft radial glows instead of discs. The texture is built
 * once per page and shared by every layer, so switching representations costs
 * no per-point image.
 */
let heatImage = null;

function heatImageDataUrl() {
  if (heatImage !== null) return heatImage || null;
  const document = globalThis.document;
  if (typeof document?.createElement !== 'function') {
    heatImage = '';
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  if (!context) {
    heatImage = '';
    return null;
  }
  const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,255,255,0.95)');
  gradient.addColorStop(0.5, 'rgba(255,255,255,0.45)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  heatImage = canvas.toDataURL('image/png');
  return heatImage;
}

/** The glow size a heat point paints with, in CSS pixels. */
const HEAT_PIXELS = 34;

export function createLiveLayer(
  entry,
  { fetchImpl, onSnapshot, onError, now = () => Date.now() } = {},
) {
  if (!entry?.id) throw new TypeError('A live layer requires a registry entry');
  let viewer = null;
  let dataSource = null;
  let enabled = false;
  // View-only visibility. The layer filter hides the data source without
  // touching `enabled`, params or the snapshot: restoring costs nothing and a
  // scene captured under a filter still sees the layer exactly as authored.
  let filterHidden = false;
  let snapshot = null;
  let lastUpdate = null;
  let lastError = null;
  let rendered = 0;
  let truncated = false;
  let inFlight = null;
  let counted = false;
  let displayMode = 'points';
  // Heat can paint any numeric field of the snapshot: '' keeps the classic
  // density field, a key paints that measure's values instead.
  let heatMeasure = '';
  // The second field of a bivariate crossing. '' keeps the single-measure
  // rendering; both keys are snapshot fields of the catalog, never a preset
  // pair, so any two numeric fields a source publishes can be crossed.
  let heatMeasureB = '';
  let heatCatalog = [];
  let heatRange = null;
  let heatRangeB = null;
  let bivariate = null;
  // Entity identity across polls: an unchanged point keeps its entity, so a
  // refresh updates positions instead of rebuilding ground-clamped geometry.
  const painted = new Map();

  const accent = liveLayerColor(entry);
  // A mode change swaps the primitive of every point: entities are rebuilt
  // once, then refreshed in place like any other poll.
  let paintedMode = displayMode;

  function clearEntities() {
    if (dataSource) {
      dataSource.entities.suspendEvents();
      for (const id of painted.keys()) dataSource.entities.removeById(id);
      dataSource.entities.resumeEvents();
    }
    painted.clear();
    rendered = 0;
  }

  /**
   * Draw the current snapshot. Called after each successful collection and on
   * enable, so a snapshot collected while disabled still appears when the layer
   * is switched on.
   */
  function paint() {
    if (!dataSource) return;
    const plan = plottableFeatures(snapshot, { limit: liveRenderLimit() });
    truncated = plan.truncated;
    if (!enabled) {
      clearEntities();
      bivariate = null;
      heatRangeB = null;
      return;
    }
    if (paintedMode !== displayMode) {
      clearEntities();
      paintedMode = displayMode;
    }
    let measure = displayMode === 'heat' ? heatMeasure : '';
    let measureB = displayMode === 'heat' ? heatMeasureB : '';
    // The metric catalog is read from the same points this layer draws, so the
    // legend never advertises a field the globe is not showing. It is kept in
    // every representation, not only heat: a points or density layer's card
    // shows the distribution of the field its features actually publish.
    heatCatalog = measureCatalog(plan.points);
    if (
      measure &&
      heatCatalog.length > 0 &&
      !heatCatalog.some((entry) => entry.key === measure)
    ) {
      // A key restored from a link or a saved state that this source no longer
      // publishes falls back to the default measure instead of painting an
      // empty field: the row control then shows what is really drawn.
      heatMeasure = '';
      measure = '';
      // The catalog stays: the row control must still offer the fields this
      // source publishes, with the default selected, so the fallback is visible
      // and reversible instead of hiding the control until the next poll.
    }
    if (
      measureB &&
      (measureB === measure ||
        // An empty catalog means "not collected yet", not "field absent": a
        // restore arrives before the first poll and must keep the pair.
        (heatCatalog.length > 0 &&
          !heatCatalog.some((entry) => entry.key === measureB)))
    ) {
      // A crossing needs a second, distinct field this source publishes;
      // otherwise the layer stays honestly mono-measure.
      heatMeasureB = '';
      measureB = '';
    }
    heatRange = measure ? measureRange(plan.points, measure) : null;
    heatRangeB = measureB ? measureRange(plan.points, measureB) : null;
    // The crossing classes come from the quantiles of the readings this layer
    // draws: real data values, no invented cut points. Cells count the same
    // points that get painted, so the legend and the globe agree.
    bivariate = null;
    if (
      measure &&
      measureB &&
      measure !== measureB &&
      heatRange &&
      heatRangeB
    ) {
      const valuesA = [];
      const valuesB = [];
      for (const point of plan.points) {
        const valueA = measureValue(point.props, measure);
        const valueB = measureValue(point.props, measureB);
        if (valueA === null || valueB === null) continue;
        valuesA.push(valueA);
        valuesB.push(valueB);
      }
      if (valuesA.length) {
        bivariate = {
          keyA: measure,
          keyB: measureB,
          labelA: heatRange.label,
          labelB: heatRangeB.label,
          unitA: heatRange.unit,
          unitB: heatRangeB.unit,
          minA: heatRange.min,
          maxA: heatRange.max,
          minB: heatRangeB.min,
          maxB: heatRangeB.max,
          breaksA: quantileBreaks(valuesA),
          breaksB: quantileBreaks(valuesB),
          counts: Array.from({ length: 9 }, () => 0),
          total: 0,
          // The same readings, on a finer equal-width grid. Every point that
          // lands in a 3×3 cell also lands in exactly one density cell, so the
          // two totals reconcile by construction.
          density: {
            size: BIVARIATE_DENSITY_SIZE,
            counts: Array.from(
              { length: BIVARIATE_DENSITY_SIZE * BIVARIATE_DENSITY_SIZE },
              () => 0,
            ),
            binsA: bivariateDensityBins(heatRange.min, heatRange.max),
            binsB: bivariateDensityBins(heatRangeB.min, heatRangeB.max),
          },
        };
      }
    }
    // A linear min–max ramp hides a field whose readings cluster near the low
    // end (water levels, free bikes): almost every halo lands on the first
    // step. Ranking the readings spreads the same values over the whole ramp,
    // while the legend still publishes the true min and max.
    let ranks = null;
    if (measure && heatRange && !bivariate) {
      const values = [];
      for (const point of plan.points) {
        const value = measureValue(point.props, measure);
        if (value !== null) values.push(value);
      }
      values.sort((left, right) => left - right);
      ranks = { values, size: values.length };
      if (ranks.size < 2) ranks = null;
    }
    const rankOf = (value) => {
      if (!ranks) return 0.6;
      let low = 0;
      let high = ranks.values.length - 1;
      while (low < high) {
        const mid = (low + high) >> 1;
        if (ranks.values[mid] < value) low = mid + 1;
        else high = mid;
      }
      return ranks.values.length > 1 ? low / (ranks.values.length - 1) : 0.6;
    };
    const heat = displayMode === 'heat' ? heatImageDataUrl() : null;
    if (displayMode === 'heat' && !heat) {
      // No canvas (headless tests): the glow cannot be built, so the layer
      // keeps drawing its points rather than showing nothing.
      paintedMode = 'points';
    }
    const effectiveMode = displayMode === 'heat' && heat ? 'heat' : 'points';
    const color = Cesium.Color.fromCssColorString(accent);
    const cellColors = bivariate
      ? BIVARIATE_COLORS.map((value) =>
          Cesium.Color.fromCssColorString(value).withAlpha(0.8),
        )
      : null;
    dataSource.entities.suspendEvents();
    try {
      const seen = new Set();
      for (const point of plan.points) {
        const value = measure ? measureValue(point.props, measure) : null;
        // A station that does not publish the chosen measure has no place on
        // that field: leaving it in would paint a zero at its location.
        if (measure && value === null) continue;
        let cell = -1;
        if (bivariate) {
          const valueB = measureValue(point.props, measureB);
          // A crossing only paints points carrying BOTH readings: a point
          // missing one axis has no class pair and must not invent one.
          if (valueB === null) continue;
          cell = bivariateCell(
            bivariateClass(value, bivariate.breaksA),
            bivariateClass(valueB, bivariate.breaksB),
          );
          bivariate.counts[cell] += 1;
          bivariate.total += 1;
          if (bivariate.density) {
            const row = bivariateDensityIndex(
              value,
              bivariate.minA,
              bivariate.maxA,
              bivariate.density.size,
            );
            const column = bivariateDensityIndex(
              valueB,
              bivariate.minB,
              bivariate.maxB,
              bivariate.density.size,
            );
            if (row >= 0 && column >= 0) {
              bivariate.density.counts[row * bivariate.density.size + column] +=
                1;
            }
          }
        }
        const id = `${entry.id}:${point.key}`;
        seen.add(id);
        const position = Cesium.Cartesian3.fromDegrees(point.lon, point.lat);
        const title = featureTitle(entry, point);
        const details = featureDetails(entry, point);
        // A value-driven halo keeps its colour and grows with the reading:
        // the weakest point is a small glow, the strongest a wide one.
        let alpha = 0.36;
        let size = HEAT_PIXELS;
        let pointColor = color;
        if (bivariate && cell >= 0) {
          // The cell owns the hue; a fixed size keeps the 3×3 reading legible
          // instead of mixing it with a per-value intensity ramp.
          alpha = 0.8;
          size = 30;
          pointColor = cellColors[cell];
        } else if (measure && heatRange) {
          const t = rankOf(value);
          // Low readings stay visible but clearly smaller than high ones:
          // the field must read as a value ramp, not a uniform stipple.
          alpha = 0.14 + 0.46 * t;
          size = 14 + 34 * t;
        }
        // Point mode wears the source's published shape: a plane for an
        // aircraft feed, a hull for AIS, a cloud mass for cloud cover, rings
        // for quakes, and so on. The image is shared per symbol kind, so a
        // dense layer adds no per-feature texture. Heat keeps its value halo.
        const symbol =
          effectiveMode === 'points'
            ? liveFeatureVisual(point, entry, { measure })
            : null;
        const existing = painted.get(id);
        if (existing) {
          existing.position = position;
          if (effectiveMode === 'heat' && existing.billboard) {
            existing.billboard.color = pointColor.withAlpha(alpha);
            existing.billboard.width = size;
            existing.billboard.height = size;
          } else if (symbol && existing.billboard) {
            existing.billboard.image = symbol.image;
            existing.billboard.width = symbol.width;
            existing.billboard.height = symbol.height;
            existing.billboard.color = pointColor.withAlpha(0.96);
          }
          existing.gevLabelModel = { title, details, accent };
          continue;
        }
        const entity =
          effectiveMode === 'heat'
            ? dataSource.entities.add({
                id,
                position,
                // Marker read by the app's generic probe, which must not open
                // its own card on top of the live infocard.
                properties: { gevLivePoint: true },
                billboard: {
                  image: heat,
                  color: pointColor.withAlpha(alpha),
                  // A heat blur is a screen-space field: a fixed pixel
                  // radius keeps one station readable over a city and many
                  // stations additive from orbit. A distance curve here made a
                  // single halo cover the viewport at close range.
                  width: size,
                  height: size,
                  disableDepthTestDistance: Number.POSITIVE_INFINITY,
                },
                gevLabelModel: { title, details, accent },
              })
            : dataSource.entities.add({
                id,
                position,
                properties: { gevLivePoint: true },
                billboard: {
                  image: symbol.image,
                  color: pointColor.withAlpha(0.96),
                  width: symbol.width,
                  height: symbol.height,
                  horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
                  verticalOrigin: Cesium.VerticalOrigin.CENTER,
                  heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
                  disableDepthTestDistance: Number.POSITIVE_INFINITY,
                },
                gevLabelModel: { title, details, accent },
              });
        painted.set(id, entity);
      }
      for (const [id, entity] of painted) {
        if (seen.has(id)) continue;
        dataSource.entities.remove(entity);
        painted.delete(id);
      }
      rendered = painted.size;
    } finally {
      dataSource.entities.resumeEvents();
    }
  }

  async function collect({ signal } = {}) {
    if (inFlight) return inFlight;
    inFlight = (async () => {
      try {
        const result = await collectSnapshot(entry, { fetchImpl, signal });
        snapshot = {
          ...result,
          id: entry.id,
          at: new Date(now()).toISOString(),
        };
        // Epoch ms: the panel's age label subtracts this from Date.now(), and
        // the shared snapshot helpers expect a number, not an ISO string.
        lastUpdate = now();
        lastError = null;
        paint();
        onSnapshot?.(snapshot);
        return true;
      } catch (error) {
        // The layer reports the failure through getStats instead of rejecting:
        // one unreachable feed must not take down the manager's refresh lane.
        lastError = String(error?.message || error);
        onError?.(error);
        return true;
      } finally {
        inFlight = null;
      }
    })();
    return inFlight;
  }

  return {
    id: entry.id,
    name: entry.name,
    icon: liveGlyph(entry.family),
    source: entry.name,
    family: entry.family,
    region: entry.region || 'Monde',
    cadence: entry.cadence || '',
    // The panel renders one heading per family; the manager copies both fields
    // into its row so the sort stays stable between repaints.
    panelGroup: entry.family,
    panelGroupOrder: FAMILY_PANEL_ORDER[entry.family] ?? 90,
    protocol: entry.protocol,
    requiresKey: entry.needsKey,
    updateInterval: entry.updateIntervalMs,
    refreshInterval: entry.updateIntervalMs,
    accent,
    dataSourceName: entry.id,

    get enabled() {
      return enabled;
    },

    get viewer() {
      return viewer;
    },

    get displayMode() {
      return displayMode;
    },

    /**
     * Draw this layer as exact points or as a density field. Every live layer
     * exposes the same two representations, so the panel can switch all of
     * them through one control.
     * @param {'points'|'heat'} mode
     * @returns {'points'|'heat'}
     */
    setDisplayMode(mode) {
      const next = normalizeLiveDisplayMode(mode);
      if (next !== displayMode) {
        displayMode = next;
        if (enabled) paint();
      }
      return displayMode;
    },

    /**
     * Which numeric field the heat field paints. '' is the point density;
     * a snapshot field key (capacity, precipitation, value…) paints that
     * measure, skipping points that do not publish it.
     * @param {string} key
     * @returns {string}
     */
    setHeatMeasure(key) {
      const next = typeof key === 'string' ? key.trim() : '';
      if (next !== heatMeasure) {
        heatMeasure = next;
        if (enabled && displayMode === 'heat') paint();
      }
      return heatMeasure;
    },

    get heatMeasure() {
      return heatMeasure;
    },

    /**
     * The second field of a bivariate crossing, or '' for the single-measure
     * rendering. The two fields are ordinary catalog keys: the crossing is a
     * generic capability, not a preset pair.
     * @param {string} key
     * @returns {string}
     */
    setHeatMeasureB(key) {
      const next = typeof key === 'string' ? key.trim() : '';
      const applied = next && next !== heatMeasure ? next : '';
      if (applied !== heatMeasureB) {
        heatMeasureB = applied;
        if (enabled && displayMode === 'heat') paint();
      }
      return heatMeasureB;
    },

    get heatMeasureB() {
      return heatMeasureB;
    },

    /**
     * Runtime parameters, the same channel every other layer uses for restores
     * and share links. A measure from a link and a measure from the row control
     * both land here, so there is one write path into `setHeatMeasure`.
     * @param {{displayMode?: string, heatMeasure?: string, heatMeasureB?: string}} params
     * @returns {boolean|undefined}
     */
    setParams(params = {}) {
      if (!params || typeof params !== 'object') return false;
      if (Object.hasOwn(params, 'displayMode'))
        this.setDisplayMode(params.displayMode);
      if (Object.hasOwn(params, 'heatMeasure'))
        this.setHeatMeasure(params.heatMeasure);
      if (Object.hasOwn(params, 'heatMeasureB'))
        this.setHeatMeasureB(params.heatMeasureB);
      return true;
    },

    getParams() {
      // `heatMeasureB` is always present so the manager's applied-params check
      // also sees an explicit clear (''), and a captured scene carries the
      // crossing exactly like the representation and the first measure.
      return { displayMode, heatMeasure, heatMeasureB };
    },

    init(target) {
      if (viewer)
        throw new Error(`Live layer ${entry.id} is already initialized`);
      viewer = target;
      // A headless viewer (scripts, tests) has no data-source collection: the
      // layer still collects and reports stats, it simply has nothing to draw.
      if (typeof viewer?.dataSources?.add !== 'function') return;
      dataSource = new Cesium.CustomDataSource(entry.id);
      dataSource.show = false;
      viewer.dataSources.add(dataSource);
    },

    enable() {
      if (!enabled && !counted) {
        counted = true;
        noteLiveLayerActive(1);
      }
      enabled = true;
      if (dataSource) dataSource.show = !filterHidden;
      paint();
      return true;
    },

    disable() {
      if (counted) {
        counted = false;
        noteLiveLayerActive(-1);
      }
      enabled = false;
      if (dataSource) dataSource.show = false;
      clearEntities();
      return true;
    },

    /** Manager-driven refresh; a disabled layer performs no request. */
    async update(_viewer, { signal } = {}) {
      if (!enabled) return true;
      return collect({ signal });
    },

    /** Direct snapshot for scripts and tests, independent of visibility. */
    async refresh({ signal } = {}) {
      return collect({ signal });
    },

    getSnapshot() {
      return snapshot;
    },

    get dataSource() {
      return dataSource;
    },

    /**
     * Hide this layer's drawing as a pure view operation (layer filter).
     * @param {boolean} hidden
     * @returns {boolean}
     */
    setFilterHidden(hidden) {
      filterHidden = hidden === true;
      if (dataSource) dataSource.show = enabled && !filterHidden;
      return filterHidden;
    },

    get filterHidden() {
      return filterHidden;
    },

    getStats() {
      return {
        // The row counts what the globe actually shows: a merged snapshot can
        // repeat an id (several JMA reports for one quake), and the panel must
        // not promise more points than were drawn. `features` keeps the raw
        // collected total for diagnostics.
        count: rendered,
        features: snapshot?.features?.length ?? 0,
        rendered,
        truncated,
        displayMode,
        measure: heatMeasure,
        measureB: heatMeasureB,
        measures: heatCatalog,
        heatRange,
        heatRangeB,
        bivariate,
        unit: 'points',
        lastUpdate,
        lastError,
        source: entry.id,
        protocol: entry.protocol,
        requiresKey: entry.needsKey,
      };
    },

    async destroy() {
      if (counted) {
        counted = false;
        noteLiveLayerActive(-1);
      }
      enabled = false;
      filterHidden = false;
      snapshot = null;
      clearEntities();
      if (dataSource) {
        viewer?.dataSources.remove(dataSource, true);
        dataSource = null;
      }
      viewer = null;
      return true;
    },
  };
}
