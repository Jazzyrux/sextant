/**
 * One presentation contract for every live layer and every live source.
 *
 * The catalogue publishes stand-alone feeds, grouped world layers and 13 847
 * per-source rows; the panel, the counters and the cards must describe all of
 * them the same way. These helpers are pure, so the uniform vocabulary (glyph,
 * accent, count, freshness, filter) is testable without a viewer or a DOM.
 */
import {
  BIVARIATE_COLORS,
  LIVE_FAMILY_COLORS,
  featureDetails,
  featureTitle,
  liveLayerColor,
  measureLabel,
} from './render.mjs';

/** One glyph per family, shared by layer rows and source cards. */
export const LIVE_FAMILY_GLYPHS = Object.freeze({
  'Géographie de référence': '🗺️',
  'Bâtiments et parcelles': '🏢',
  'Entreprises et établissements': '🏭',
  'Capacités et disponibilités': '🔌',
  'Mobilité terrestre': '🚆',
  'Maritime et ports': '⚓',
  'Aviation et logistique': '✈️',
  'Météo et aléas': '🌩️',
  'Observation terrestre': '🛰️',
  'Énergie et réseaux': '⚡',
  'Immobilier et projets': '🏗️',
  'Emploi et compétences': '👷',
  'Commerce et production': '📦',
  'Économie et échanges': '💱',
  'Événements et contraintes': '🚨',
  'Missions et résultats': '🎯',
});

const FALLBACK_GLYPH = '📡';

/** The glyph a family (or an unknown family) presents with. */
export function liveGlyph(family) {
  return LIVE_FAMILY_GLYPHS[family] || FALLBACK_GLYPH;
}

/** How a live layer draws: exact points, or a soft density field. */
export const LIVE_DISPLAY_MODES = Object.freeze(['points', 'heat']);

export function normalizeLiveDisplayMode(mode) {
  return LIVE_DISPLAY_MODES.includes(mode) ? mode : 'points';
}

export function liveDisplayModeLabel(mode) {
  return normalizeLiveDisplayMode(mode) === 'heat' ? 'Chaleur' : 'Points';
}

/** Grouped digits with a narrow no-break space, stable under node --test. */
export function formatLiveCount(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) return '0';
  return Math.round(number)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
}

const PROTOCOL_LABELS = Object.freeze({
  'http-json': 'HTTP JSON',
  'http-csv': 'HTTP CSV',
  'http-xml': 'HTTP XML',
  'http-xlsx': 'HTTP XLSX',
  'http-geojson': 'GeoJSON',
  'http-gtfs': 'GTFS',
  'gtfs-rt': 'GTFS-RT',
  gbfs: 'GBFS',
  osem: 'openSenseMap',
  kiwise: 'KiWIS',
  mqtt: 'MQTT',
  websocket: 'WebSocket',
  wms: 'WMS',
  wmts: 'WMTS',
});

export function liveProtocolLabel(protocol) {
  return PROTOCOL_LABELS[protocol] || String(protocol || 'inconnu');
}

/** A source's uniform card: header, facts and the identity of its layer. */
export function liveSourceCard(entry) {
  const layerId = entry?.group || entry?.id || '';
  return {
    id: String(entry?.id || ''),
    title: String(entry?.name || entry?.id || ''),
    subtitle: [entry?.family, liveProtocolLabel(entry?.protocol)]
      .filter(Boolean)
      .join(' · '),
    glyph: liveGlyph(entry?.family),
    accent: liveLayerColor(entry),
    layerId,
    facts: [
      { label: 'Couche', value: layerId || '—' },
      { label: 'Famille', value: entry?.family || '—' },
      { label: 'Région', value: entry?.region || 'Monde' },
      { label: 'Cadence', value: entry?.cadence || 'inconnue' },
    ],
  };
}

/**
 * One row per live layer, in the same shape for all 42 of them:
 * accent, glyph, count, cadence and drawing mode.
 */
export function liveLayerRow(entry, stats = {}) {
  const count = Number(stats.rendered ?? stats.count ?? 0) || 0;
  const features = Number(stats.features ?? count) || 0;
  return {
    id: String(entry?.id || ''),
    name: String(entry?.name || entry?.id || ''),
    family: entry?.family || '',
    glyph: liveGlyph(entry?.family),
    accent: liveLayerColor(entry),
    count,
    countText: formatLiveCount(count),
    detail:
      features > count
        ? `${formatLiveCount(features)} collectés · ${formatLiveCount(count)} tracés`
        : `${formatLiveCount(count)} tracés`,
    cadence: entry?.cadence || '',
    mode: normalizeLiveDisplayMode(stats.displayMode),
    // Heat can paint a numeric field; the row carries the chosen measure, its
    // catalog and its scale so the panel offers and describes the same field
    // the globe is drawing.
    measure: typeof stats.measure === 'string' ? stats.measure : '',
    measureB: typeof stats.measureB === 'string' ? stats.measureB : '',
    measures: Array.isArray(stats.measures) ? stats.measures : [],
    heatRange: stats.heatRange || null,
    heatRangeB: stats.heatRangeB || null,
    // The cell counts of a bivariate crossing, computed by the layer from the
    // same points it painted. Null while the layer draws one measure.
    bivariate: stats.bivariate || null,
    truncated: stats.truncated === true,
    error: stats.lastError ? String(stats.lastError) : '',
  };
}

/**
 * One layer's Apple-style information card: representation, chosen heat
 * measure, point volume and — for a measured heat field — the exact range the
 * heat key draws. Every value is read from the same row the layer select and
 * the legend read, so a card can never disagree with the controls beside it.
 */
export function liveLayerCard(row) {
  const heat = normalizeLiveDisplayMode(row?.mode) === 'heat';
  const measures = Array.isArray(row?.measures) ? row.measures : [];
  const chosen = measures.find((measure) => measure.key === row?.measure) || null;
  const range =
    heat && row?.measure && row?.heatRange?.key === row.measure
      ? row.heatRange
      : null;
  // Every representation shows the same distribution. Heat with a chosen field
  // uses the key's own range; points and density fall back to the layer's
  // best-covered numeric field, straight from the snapshot's features. A layer
  // with no usable numeric field gets no bars at all.
  const fallback = !range && measures.length
    ? measures.find(
        (measure) => Number(measure.count) > 0 && measure.unit,
      ) ||
      measures.find((measure) => Number(measure.count) > 0) ||
      null
    : null;
  const source = range || fallback;
  const unit = source?.unit || chosen?.unit || '';
  const bins = Array.isArray(source?.bins) ? source.bins : [];
  const maxBin = bins.reduce(
    (top, bin) => Math.max(top, Number(bin.count) || 0),
    0,
  );
  const histogram = bins.length
    ? {
        key: String(source.key || ''),
        label: range
          ? chosen?.label || measureLabel(row.measure)
          : fallback?.label || measureLabel(fallback?.key),
        count: Number(source.count) || 0,
        countText: formatLiveCount(source.count),
        minText: formatMeasureValue(source.min, unit),
        maxText: formatMeasureValue(source.max, unit),
        maxCount: maxBin,
        bins: bins.map((bin) => ({
          from: Number(bin.from),
          to: Number(bin.to),
          count: Number(bin.count) || 0,
          share: maxBin ? Math.round(((Number(bin.count) || 0) / maxBin) * 100) : 0,
          // A non-empty bin stays visible even when it is a sliver of the peak.
          height: Math.max(
            (Number(bin.count) || 0) > 0 ? 6 : 2,
            maxBin
              ? Math.round(((Number(bin.count) || 0) / maxBin) * 100)
              : 0,
          ),
          fromText: formatMeasureValue(bin.from, unit),
          toText: formatMeasureValue(bin.to, unit),
        })),
      }
    : null;
  // One vocabulary for every representation: the summary names the field the
  // distribution is actually drawn from, its range and the count's unit. A
  // density without a numeric field says so instead of pretending a range.
  const fieldLabel = histogram
    ? histogram.label
    : heat && row?.measure
      ? chosen?.label || measureLabel(row.measure)
      : heat
        ? 'Densité de points'
        : 'Pas de mesure numérique';
  return {
    id: String(row?.id || ''),
    name: String(row?.name || row?.id || ''),
    family: String(row?.family || ''),
    glyph: row?.glyph || liveGlyph(row?.family),
    accent: row?.accent || liveLayerColor({ family: row?.family }),
    enabled: row?.enabled === true,
    mode: heat ? 'heat' : 'points',
    modeLabel: liveDisplayModeLabel(heat ? 'heat' : 'points'),
    volume: Number(row?.count) || 0,
    volumeText: formatLiveCount(row?.count),
    volumeLabel: 'points tracés',
    measureKey: heat ? String(row?.measure || '') : '',
    measureLabel: fieldLabel,
    measures: heat ? measures : [],
    unit,
    range: range
      ? {
          key: range.key,
          count: Number(range.count) || 0,
          min: Number(range.min),
          max: Number(range.max),
          unit,
          minText: formatMeasureValue(range.min, unit),
          maxText: formatMeasureValue(range.max, unit),
        }
      : null,
    rangeText: histogram
      ? `${histogram.minText} – ${histogram.maxText}`
      : range
        ? `${formatMeasureValue(range.min, unit)} – ${formatMeasureValue(range.max, unit)}`
        : heat
          ? 'Densité relative'
          : '—',
    histogram,
    noMeasure: !histogram,
    cadence: String(row?.cadence || ''),
    age: String(row?.age || ''),
  };
}

/** Counter strip shared by the panel header. */
export function summarizeLiveLayers(rows = [], { sources = 0 } = {}) {
  let active = 0;
  let points = 0;
  const families = new Set();
  for (const row of rows) {
    if (!row) continue;
    if (row.enabled) active += 1;
    points += Number(row.count) || 0;
    if (row.family) families.add(row.family);
  }
  return {
    sources,
    layers: rows.length,
    active,
    points,
    families: families.size,
  };
}

const FOLD = (value) =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/**
 * Filter the registry without leaving the loaded list: family, protocol and
 * "only feeds that put points on the globe" compose with the text search.
 */
export function filterLiveSources(
  entries,
  {
    family = '',
    protocol = '',
    drawingOnly = false,
    drawnLayers = new Set(),
  } = {},
) {
  const list = Array.isArray(entries) ? entries : [];
  if (!family && !protocol && !drawingOnly) return list;
  const wantedFamily = FOLD(family);
  return list.filter((entry) => {
    if (wantedFamily && !FOLD(entry.family).includes(wantedFamily))
      return false;
    if (protocol && entry.protocol !== protocol) return false;
    if (drawingOnly) {
      const layerId = entry.group || entry.id;
      if (!drawnLayers.has(layerId)) return false;
    }
    return true;
  });
}

/**
 * The layer-list filters: representation, chosen heat measure and family.
 * They act on the same rows the panel renders and the globe draws, so hiding a
 * layer here removes it from the counters and the heat key too. A measure
 * filter matches only a heat layer that explicitly chose that field — the one
 * the row select shows — never a density layer that happens to publish it.
 */
export function filterLiveLayers(
  rows,
  { mode = '', measure = '', family = '' } = {},
) {
  const list = Array.isArray(rows) ? rows : [];
  if (!mode && !measure && !family) return list;
  const wantedFamily = FOLD(family);
  return list.filter((row) => {
    if (mode && normalizeLiveDisplayMode(row?.mode) !== mode) return false;
    if (wantedFamily && !FOLD(row?.family).includes(wantedFamily)) return false;
    if (measure) {
      if (normalizeLiveDisplayMode(row?.mode) !== 'heat') return false;
      if (String(row?.measure || '') !== measure) return false;
    }
    return true;
  });
}

/**
 * The filtered view of the layer list, as data rather than as a mutation.
 *
 * A layer filter must not change layer state: hidden layers keep `enabled`,
 * their params and their snapshot, and only their drawing is hidden by the
 * module. Everything the panel shows while filtered (rows, counters, heat key,
 * hidden count) is therefore derived here from the same rows in one place, and
 * clearing the filters returns the pre-filter values in the same frame.
 *
 * `sources` is the registry count (the panel's Sources counter), `measure` the
 * global heat selection whose scale the key describes.
 */
export function liveLayerFilterView(
  rows,
  { mode = '', measure = '', family = '' } = {},
  { sources = 0, measure: selectedMeasure = '', measureB = '' } = {},
) {
  const list = Array.isArray(rows) ? rows : [];
  const active = Boolean(mode || measure || family);
  const visible = active ? filterLiveLayers(list, { mode, measure, family }) : list;
  const matching = new Set(visible.map((row) => row.id));
  return {
    active,
    rows: visible,
    hiddenIds: active
      ? list
          .filter((row) => row.enabled === true && !matching.has(row.id))
          .map((row) => row.id)
      : [],
    counters: {
      // "Couches" is the registry total and never shrinks with a view filter;
      // only what is actually drawn (actives, points, families) follows it.
      ...summarizeLiveLayers(visible, { sources }),
      layers: list.length,
    },
    legend: liveHeatLegend(visible, {
      measure: selectedMeasure,
      measureB,
    }),
  };
}

/** Families present in the registry with their source counts, for a picker. */
export function liveFamilyCounts(entries = []) {
  const counts = new Map();
  for (const entry of entries) {
    const family = entry?.family || '';
    if (!family) continue;
    counts.set(family, (counts.get(family) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([family, count]) => ({
      family,
      count,
      glyph: liveGlyph(family),
      accent: LIVE_FAMILY_COLORS[family] || '',
    }))
    .sort((left, right) => right.count - left.count);
}

/** Protocols present in the registry, commonest first. */
export function liveProtocolCounts(entries = []) {
  const counts = new Map();
  for (const entry of entries) {
    const protocol = entry?.protocol || '';
    if (!protocol) continue;
    counts.set(protocol, (counts.get(protocol) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([protocol, count]) => ({
      protocol,
      count,
      label: liveProtocolLabel(protocol),
    }))
    .sort((left, right) => right.count - left.count);
}

/** "il y a 12 s" for a snapshot timestamp, uniform across every layer. */
export function liveAgeText(timestamp, nowMs = Date.now()) {
  const at = Number(timestamp);
  if (!Number.isFinite(at) || at <= 0) return 'jamais';
  const seconds = Math.max(0, Math.floor((nowMs - at) / 1000));
  if (seconds < 5) return "à l'instant";
  if (seconds < 60) return `il y a ${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `il y a ${minutes} min`;
  return `il y a ${Math.floor(minutes / 60)} h`;
}

/**
 * What a globe click opens: the same card as the panel, built from the picked
 * feature and the layer's own catalogue identity.
 */
export function livePointCard(entry, feature) {
  const accent = liveLayerColor(entry);
  const measures = featureDetails(entry, feature, { limit: 6 }).map((line) => {
    const cut = line.indexOf(': ');
    return cut > 0
      ? { label: line.slice(0, cut), value: line.slice(cut + 2) }
      : { label: 'Mesure', value: line };
  });
  return {
    id: `${entry?.id || ''}:${feature?.key || ''}`,
    title: featureTitle(entry, feature) || String(entry?.name || ''),
    subtitle: [entry?.name, entry?.family].filter(Boolean).join(' · '),
    glyph: liveGlyph(entry?.family),
    accent,
    facts: [
      { label: 'Couche', value: String(entry?.name || entry?.id || '—') },
      { label: 'Famille', value: entry?.family || '—' },
      { label: 'Région', value: entry?.region || 'Monde' },
      { label: 'Cadence', value: entry?.cadence || 'inconnue' },
    ],
    measures,
    coordinates:
      Number.isFinite(Number(feature?.lat)) &&
      Number.isFinite(Number(feature?.lon))
        ? { lat: Number(feature.lat), lon: Number(feature.lon) }
        : null,
  };
}

/** A reading with its unit, formatted for a legend or a caption. */
export function formatMeasureValue(value, unit = '') {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  // Measurements can be negative (temperature, altitude): count formatting
  // clamps at zero, which used to print every negative reading and bin edge
  // as 0. Keep one decimal for non-integers and the sign throughout.
  const rounded = Math.round(number * 10) / 10;
  const text = Number.isInteger(rounded)
    ? String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f')
    : rounded.toFixed(1);
  if (!unit) return text;
  // Tight units read as part of the number (37 % is wrong, 37 % is only a
  // typographic rule for long units): keep °C and % glued, separate the rest.
  if (unit === '%' || unit === '°C' || unit.startsWith('°'))
    return `${text}${unit}`;
  return `${text} ${unit}`;
}

/**
 * The numeric fields the heat field can paint, merged across every drawn heat
 * layer: one option per field, with the coverage and range the panel shows.
 */
export function liveHeatMeasures(rows = []) {
  const merged = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (row?.mode !== 'heat' || !(Number(row.count) > 0)) continue;
    for (const measure of Array.isArray(row.measures) ? row.measures : []) {
      if (!measure?.key || !(Number(measure.count) > 0)) continue;
      const existing = merged.get(measure.key);
      if (existing) {
        existing.count += Number(measure.count) || 0;
        existing.min = Math.min(existing.min, Number(measure.min));
        existing.max = Math.max(existing.max, Number(measure.max));
        continue;
      }
      merged.set(measure.key, {
        key: measure.key,
        label: measure.label || measure.key,
        unit: measure.unit || '',
        count: Number(measure.count) || 0,
        min: Number(measure.min),
        max: Number(measure.max),
      });
    }
  }
  return [...merged.values()].sort(
    (left, right) =>
      right.count - left.count || left.label.localeCompare(right.label),
  );
}

/**
 * The heat key shown while at least one layer draws as heat. Its colour is
 * the family's accent when a single family is on, and a neutral warm tone
 * when several families share the field.
 */
export function liveHeatLegend(
  rows = [],
  { measure: measureKey = '', measureB: measureBKey = '' } = {},
) {
  const heat = (Array.isArray(rows) ? rows : []).filter(
    (row) => row?.mode === 'heat',
  );
  const drawn = heat.filter((row) => (Number(row.count) || 0) > 0);
  const points = drawn.reduce(
    (total, row) => total + (Number(row.count) || 0),
    0,
  );
  const families = [];
  const byFamily = new Map();
  // Each layer keeps its own numeric field; the key names the measure of every
  // family, so a mixed field stays readable instead of pretending one measure
  // describes every halo on screen.
  const measureKeys = new Set();
  const labelOf = (row) => {
    const key = row?.heatRange?.key;
    if (!key) return null;
    measureKeys.add(key);
    return {
      key,
      label:
        (Array.isArray(row.measures)
          ? row.measures.find((entry) => entry.key === key)?.label
          : '') || measureLabel(key),
    };
  };
  for (const row of drawn) {
    const family = row.family || '';
    if (!family) continue;
    const measure = labelOf(row);
    // A family painting two fields is two rows: one line claiming a single
    // measure for 94 cloudy and 894 river points would be false for one of them.
    const slot = `${family}\u0000${measure?.key || ''}`;
    const existing = byFamily.get(slot);
    if (existing) {
      existing.points += Number(row.count) || 0;
      continue;
    }
    const entry = {
      family,
      glyph: row.glyph || liveGlyph(family),
      label: shortFamilyLabel(family),
      accent: row.accent || liveLayerColor({ family }),
      points: Number(row.count) || 0,
      measureKey: measure?.key || '',
      measureLabel: measure?.label || '',
    };
    byFamily.set(slot, entry);
    families.push(entry);
  }
  // The measure is aggregated over the layers that actually painted it: the
  // legend's range and coverage always describe the visible field.
  // A crossing is described only when both selected fields were painted by at
  // least one visible layer, and its counts are the ones those layers
  // accumulated: summing them is summing points, not estimating anything.
  let crossing = null;
  if (measureKey && measureBKey && measureBKey !== measureKey) {
    const crossed = drawn
      .map((row) => row.bivariate)
      .filter(
        (entry) =>
          entry && entry.keyA === measureKey && entry.keyB === measureBKey,
      );
    if (crossed.length) {
      const counts = Array.from({ length: 9 }, () => 0);
      let total = 0;
      for (const entry of crossed) {
        for (let index = 0; index < 9; index += 1)
          counts[index] += Number(entry.counts?.[index]) || 0;
        total += Number(entry.total) || 0;
      }
      const first = crossed[0];
      // The density grid is summed cell by cell from the layers that drew the
      // crossing. Its total must equal the 3×3 total: same points, same edges.
      const densitySize = Number(first.density?.size) || 0;
      let density = null;
      if (densitySize) {
        const densityCounts = Array.from(
          { length: densitySize * densitySize },
          () => 0,
        );
        for (const entry of crossed) {
          if (Number(entry.density?.size) !== densitySize) continue;
          for (let index = 0; index < densityCounts.length; index += 1)
            densityCounts[index] += Number(entry.density?.counts?.[index]) || 0;
        }
        const densityTotal = densityCounts.reduce(
          (sum, count) => sum + count,
          0,
        );
        const densityMax = densityCounts.reduce(
          (top, count) => Math.max(top, count),
          0,
        );
        const binsA = first.density?.binsA || [];
        const binsB = first.density?.binsB || [];
        const densityCells = densityCounts.map((count, index) => {
          const row = Math.floor(index / densitySize);
          const column = index % densitySize;
          const a = binsA[row] || { from: first.minA, to: first.maxA };
          const b = binsB[column] || { from: first.minB, to: first.maxB };
          const share = densityMax
            ? Math.round((count / densityMax) * 100)
            : 0;
          return {
            index,
            row,
            column,
            count,
            share,
            ink: share >= 62 ? '#111820' : '#f6f9fd',
            aText: `${formatMeasureValue(a.from, first.unitA)}–${formatMeasureValue(a.to, first.unitA)}`,
            bText: `${formatMeasureValue(b.from, first.unitB)}–${formatMeasureValue(b.to, first.unitB)}`,
            label: `${first.labelA} ${formatMeasureValue(a.from, first.unitA)}–${formatMeasureValue(a.to, first.unitA)} · ${first.labelB} ${formatMeasureValue(b.from, first.unitB)}–${formatMeasureValue(b.to, first.unitB)} : ${formatLiveCount(count)} points`,
          };
        });
        density = {
          size: densitySize,
          counts: densityCounts,
          cells: densityCells,
          total: densityTotal,
          max: densityMax,
          binsA,
          binsB,
          minAText: formatMeasureValue(first.minA, first.unitA),
          maxAText: formatMeasureValue(first.maxA, first.unitA),
          minBText: formatMeasureValue(first.minB, first.unitB),
          maxBText: formatMeasureValue(first.maxB, first.unitB),
          labelA: first.labelA,
          labelB: first.labelB,
          // Stated in the legend so the cell colours have an explicit scale.
          caption: `${formatLiveCount(densityTotal)} points · ${densitySize} × ${densitySize} · cases de ${formatMeasureValue((first.maxA - first.minA) / densitySize, first.unitA)} × ${formatMeasureValue((first.maxB - first.minB) / densitySize, first.unitB)}`,
          reconciles: densityTotal === total,
        };
      }
      const words = ['Faible', 'Moyen', 'Élevé'];
      const bounds = (index, breaks, min, max) => {
        const from = index === 0 ? min : breaks[index - 1];
        const to = index === 2 ? max : breaks[index];
        return { from, to };
      };
      const cells = counts.map((count, index) => {
        const aClass = Math.floor(index / 3);
        const bClass = index % 3;
        const a = bounds(aClass, first.breaksA, first.minA, first.maxA);
        const b = bounds(bClass, first.breaksB, first.minB, first.maxB);
        return {
          index,
          aClass,
          bClass,
          count,
          color: BIVARIATE_COLORS[index],
          // Ink that stays readable on both the pale and the deep cells.
          ink: index === 0 || index === 1 || index === 3 ? '#111820' : '#f6f9fd',
          aWord: words[aClass],
          bWord: words[bClass],
          shortLabel: `${words[aClass]} · ${words[bClass]}`,
          aLabel: `${words[aClass]} (${formatMeasureValue(a.from, first.unitA)}–${formatMeasureValue(a.to, first.unitA)})`,
          bLabel: `${words[bClass]} (${formatMeasureValue(b.from, first.unitB)}–${formatMeasureValue(b.to, first.unitB)})`,
          label: `${first.labelA} (${words[aClass].toLowerCase()}) · ${first.labelB} (${words[bClass].toLowerCase()})`,
        };
      });
      crossing = {
        keyA: measureKey,
        keyB: measureBKey,
        labelA: first.labelA,
        labelB: first.labelB,
        unitA: first.unitA,
        unitB: first.unitB,
        minA: first.minA,
        maxA: first.maxA,
        minB: first.minB,
        maxB: first.maxB,
        breaksA: first.breaksA,
        breaksB: first.breaksB,
        counts,
        cells,
        density,
        total,
        colors: BIVARIATE_COLORS,
        words,
        // The four corners the user reads first: both low, A high/B low,
        // A low/B high, both high.
        corners: [cells[0], cells[2], cells[6], cells[8]],
        caption: `${formatLiveCount(total)} points croisés`,
      };
    }
  }
  let measure = null;
  if (measureKey) {
    const ranges = drawn
      .map((row) => row.heatRange)
      .filter((range) => range?.key === measureKey && Number(range.count) > 0);
    if (ranges.length) {
      const label =
        drawn
          .flatMap((row) => (Array.isArray(row.measures) ? row.measures : []))
          .find((entry) => entry.key === measureKey)?.label || measureKey;
      const unit = ranges.find((range) => range.unit)?.unit || '';
      const min = Math.min(...ranges.map((range) => Number(range.min)));
      const max = Math.max(...ranges.map((range) => Number(range.max)));
      const count = ranges.reduce(
        (total, range) => total + (Number(range.count) || 0),
        0,
      );
      measure = {
        key: measureKey,
        label,
        unit,
        count,
        min,
        max,
        minText: formatMeasureValue(min, unit),
        maxText: formatMeasureValue(max, unit),
        caption: `${formatLiveCount(count)} valeurs publiées`,
      };
    } else {
      measure = {
        key: measureKey,
        label: measureLabel(measureKey),
        unit: '',
        count: 0,
        min: null,
        max: null,
        minText: '—',
        maxText: '—',
        caption: 'Aucune valeur publiée pour cette mesure',
      };
    }
  }
  return {
    visible: heat.length > 0,
    layers: heat.length,
    points,
    families,
    measure,
    bivariate: crossing,
    // The pair is selected but no visible layer publishes both fields: the map
    // is honestly mono-measure, and the key must say why instead of looking
    // like the user never chose a crossing.
    crossingUnavailable: Boolean(measureKey && measureBKey && !crossing),
    // More than one numeric field painted at once: the key names each family's
    // measure rather than one header that would be false for half the field.
    mixed: measureKeys.size > 1,
    // Any painted measure at all, even a single one: without a global selection
    // the key names the field each family draws rather than claiming density.
    measured: measureKeys.size > 0,
    measures: [...measureKeys],
    accent: families.length === 1 ? families[0].accent : '#ffb46b',
  };
}

/**
 * Age of the freshest datum per family, for the counter strip: one entry per
 * active family, most recent first, with the layers and points it carries.
 */
/** The first word of a family name, for a chip that must stay compact. */
export function shortFamilyLabel(family) {
  const text = String(family || '').trim();
  if (!text) return '';
  return text.split(/\s+/)[0];
}

export function liveFamilyFreshness(rows = [], nowMs = Date.now()) {
  const byFamily = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row?.enabled) continue;
    const family = row.family || '';
    if (!family) continue;
    const at = Number(row.lastUpdate) || 0;
    const entry = byFamily.get(family) || {
      family,
      glyph: row.glyph || liveGlyph(family),
      label: shortFamilyLabel(family),
      accent: row.accent || liveLayerColor({ family }),
      layers: 0,
      points: 0,
      latest: 0,
    };
    entry.layers += 1;
    entry.points += Number(row.count) || 0;
    entry.latest = Math.max(entry.latest, at);
    byFamily.set(family, entry);
  }
  return [...byFamily.values()]
    .map((entry) => ({
      ...entry,
      age: liveAgeText(entry.latest, nowMs),
      ageMs: entry.latest ? Math.max(0, nowMs - entry.latest) : Infinity,
    }))
    .sort((left, right) => left.ageMs - right.ageMs);
}
