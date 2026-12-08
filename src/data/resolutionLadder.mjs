import { msg } from '../i18n/marker.js';

/**
 * L'échelle de résolution d'une donnée : la même observation ne se lit pas au
 * même niveau selon l'altitude de la caméra.
 *
 * Un tableau du PIB par pays se lit au niveau pays quand le globe est entier à
 * l'écran ; dès qu'on entre dans un pays, ce sont ses provinces qui doivent
 * répondre, puis ses villes — et une heatmap entre les villes quand la donnée
 * existe à cette maille. L'inverse vaut aussi : en dézoomant, on re-agrège au
 * niveau supérieur au lieu de laisser 40 000 points saturer la planète.
 *
 * Trois règles, et ce module ne fait qu'elles :
 *
 *  1. **Aucun niveau n'est fabriqué.** Un point ne se lit qu'au niveau qu'il
 *     déclare (`level` / `granularity` / `scale`) et seulement s'il porte les
 *     clés de ce niveau. Une ville sans pays n'est pas une ville : elle est
 *     écartée du niveau ville, jamais déplacée ni rattachée au hasard.
 *  2. **On n'additionne pas deux fournisseurs.** Dans un même groupe, les
 *     valeurs ne s'additionnent qu'à l'intérieur d'une même série
 *     (source + mesure + année + devise) ; deux séries dans le même groupe sont
 *     signalées, pas fondues.
 *  3. **Une valeur absente n'est pas zéro.** Une ligne sans mesure ne produit
 *     pas de groupe : le niveau reste `available: false` au lieu de dessiner un
 *     point neutre qui se lirait comme une donnée.
 *
 * Le module est pur — ni Cesium, ni DOM, ni réseau — pour que les seuils, les
 * agrégations et les mailles se testent sans planète.
 */

/** Du plus grossier au plus fin. L'ordre est le contrat, pas une préférence. */
export const LADDER_LEVELS = Object.freeze([
  'world',
  'country',
  'region',
  'city',
]);

/**
 * Seuil de zoom à partir duquel un niveau parle. Le zoom est celui de la
 * fenêtre visible : `log2(360 / largeur en degrés)`, donc 0 quand le globe
 * entier tient à l'écran. Les seuils se lisent en degrés, pas en altitude —
 * c'est ce que l'œil voit :
 *
 *  - monde   : 40° et plus de largeur (un continent, la planète) ;
 *  - pays    : 8° à 40° (le pays remplit la vue) ;
 *  - régions : 1° à 8° (on est entré dedans) ;
 *  - villes  : moins de 1° (une agglomération).
 */
export const LEVEL_ZOOM = Object.freeze({
  world: 0,
  country: 3.2,
  region: 5.5,
  city: 8.5,
});

export const LEVEL_LABELS = Object.freeze({
  world: 'Monde',
  country: 'Pays',
  region: 'Régions',
  city: 'Villes',
  unknown: 'Niveau inconnu',
});

/**
 * Les dialectes publiés : un recensement dit `commune`, une banque `province`,
 * un pipeline `level: 'city'`. On les ramène aux quatre niveaux sans en
 * inventer un cinquième.
 */
const LEVEL_ALIASES = Object.freeze({
  world: 'world',
  global: 'world',
  planet: 'world',
  country: 'country',
  national: 'country',
  nation: 'country',
  state: 'region',
  province: 'region',
  region: 'region',
  county: 'region',
  department: 'region',
  departement: 'region',
  nuts: 'region',
  subnational: 'region',
  // Le recensement CKAN classe déjà `dataset` et `zone` au niveau 2
  // (« territoire couvert ») : on garde sa lecture, on n'en invente pas une.
  dataset: 'region',
  zone: 'region',
  territory: 'region',
  city: 'city',
  town: 'city',
  commune: 'city',
  municipality: 'city',
  local: 'city',
  postal: 'city',
  // … et `site`, `row`, `point`, `geometry` au niveau 3 (« site »), local.
  site: 'city',
  row: 'city',
  point: 'city',
  geometry: 'city',
  place: 'city',
});

function finite(value) {
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function text(value) {
  const string = value === null || value === undefined ? '' : String(value);
  return string.trim();
}

/** `City`, `PROVINCE`, `commune` → `city`, `region`, `city` ; sinon `unknown`. */
export function normalizeLevel(value) {
  const key = text(value).toLowerCase();
  return LEVEL_ALIASES[key] || 'unknown';
}

/**
 * Le niveau qu'une ligne déclare, sans défaut inventé. Un `level` numérique
 * (1, 2, 3 chez les atlas CKAN) ne dit pas le nom du niveau : on passe au champ
 * suivant plutôt que de rendre la ligne illisible.
 */
export function declaredLevel(row) {
  for (const candidate of [row?.level, row?.granularity, row?.scale]) {
    const level = normalizeLevel(candidate);
    if (level !== 'unknown') return level;
  }
  return 'unknown';
}

/** Les niveaux réellement présents dans un jeu de lignes. */
export function availableLevels(rows = []) {
  const levels = new Set();
  for (const row of rows) {
    const level = declaredLevel(row);
    if (level !== 'unknown') levels.add(level);
  }
  return levels;
}

/** Le niveau que le zoom appelle, seuils seuls. */
export function levelForZoom(zoom) {
  const value = finite(zoom);
  if (value === null) return 'world';
  let level = 'world';
  for (const candidate of LADDER_LEVELS) {
    if (value >= LEVEL_ZOOM[candidate]) level = candidate;
  }
  return level;
}

/**
 * Le niveau à dessiner : le plus fin que le zoom autorise ET que la donnée
 * contient. Quand le zoom est plus fin que la donnée disponible, on garde le
 * niveau le plus fin présent (mieux vaut des villes que rien) ; quand rien
 * n'existe, `null` — l'appelant affiche son message, pas une carte vide.
 */
export function pickLevel(zoom, available) {
  const levels =
    available instanceof Set ? available : new Set(available || []);
  const usable = LADDER_LEVELS.filter((level) => levels.has(level));
  if (!usable.length) return null;
  const wanted = levelForZoom(zoom);
  const atOrBelow = usable.filter(
    (level) => LADDER_LEVELS.indexOf(level) <= LADDER_LEVELS.indexOf(wanted),
  );
  if (atOrBelow.length) return atOrBelow[atOrBelow.length - 1];
  return usable[0];
}

/**
 * La ligne de légende d'une maille.
 *
 * À la maille pays, la légende décrit des classes de couleur (choroplèthe).
 * Aux mailles fines, les points sont teintés par territoire et leur taille porte
 * le poids : publier des classes de valeur serait donc faux. La feuille reçoit
 * ce que la maille montre vraiment — son nom, son nombre de cellules et
 * l'étendue réellement mesurée.
 * @param {{level:string|null, rows?:Array, format?:Function, count?:number}} options
 * @returns {Array<{label:string,color:string}>}
 */
export function levelLegend({ level, rows = [], format, count = 5 } = {}) {
  const label = LEVEL_LABELS[level];
  if (!label) return [];
  const list = Array.isArray(rows) ? rows : [];
  const values = list
    .filter((row) => Number.isFinite(row?.value))
    .map((row) => row.value)
    .sort((left, right) => left - right);
  const cells = values.length || list.length;
  const fmt =
    typeof format === 'function'
      ? format
      : (value) =>
          new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(
            value,
          );
  const rowsOut = [
    {
      label: `${label} · ${cells} ${cells > 1 ? msg('mailles') : msg('maille')}`,
      color: 'rgba(120, 132, 146, 0.55)',
    },
  ];
  if (values.length) {
    const first = values[0];
    const last = values[values.length - 1];
    rowsOut.push({
      label: first === last ? fmt(first) : `${fmt(first)} – ${fmt(last)}`,
      color: 'rgba(240, 160, 70, 0.55)',
    });
  }
  return rowsOut.slice(0, count);
}

/** Le zoom d'une largeur visible, en degrés de longitude. */
export function zoomFromSpan(spanDegrees) {
  const span = finite(spanDegrees);
  if (span === null || span <= 0) return 18;
  return Math.max(0, Math.min(18, Math.log2(360 / span)));
}

/**
 * Le zoom d'une caméra Cesium, sans Cesium : la hauteur, l'ouverture verticale
 * et la hauteur de la fenêtre donnent la largeur au sol, dont on tire le zoom.
 * Une caméra à 20 000 km voit le globe (zoom 0), une caméra à 800 km voit un
 * pays (zoom ~5,5), une caméra à 100 km voit une agglomération (zoom ~8,5).
 */
export function cameraZoom({
  height,
  fovyRadians = Math.PI / 3,
  pixelHeight = 900,
} = {}) {
  const altitude = finite(height);
  const pixels = finite(pixelHeight);
  const fov = finite(fovyRadians) ?? Math.PI / 3;
  if (altitude === null || altitude <= 0 || pixels === null || pixels <= 0)
    return null;
  const spanDegrees = (2 * altitude * Math.tan(fov / 2)) / 111_320;
  return Math.round(zoomFromSpan(spanDegrees) * 100) / 100;
}

/** La clé géographique d'une ligne à un niveau, ou null si elle n'y tient pas. */
export function rowKey(row, level) {
  const target = normalizeLevel(level);
  const country = text(row?.country).toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) {
    if (target === 'world') return 'world';
    return null;
  }
  if (target === 'world') return 'world';
  if (target === 'country') return `country:${country}`;
  const region = text(
    row?.regionCode ??
      row?.region ??
      row?.state ??
      row?.admin1 ??
      row?.province ??
      row?.department ??
      row?.regionName ??
      // Un point de province porte son nom, sans champ « region ».
      row?.name,
  )
    .toLowerCase()
    .replace(/\s+/g, '-');
  if (target === 'region')
    return region ? `country:${country}/region:${region}` : null;
  const city = text(
    row?.cityCode ??
      row?.city ??
      row?.commune ??
      row?.locality ??
      row?.place ??
      row?.town ??
      row?.municipality ??
      // Une commune INSEE n'a pas de champ « city » : son nom est sa clé.
      row?.name,
  )
    .toLowerCase()
    .replace(/\s+/g, '-');
  // Une ville n'a pas besoin de sa région pour être placée : son pays et son
  // nom suffisent, et exiger la région écarterait la moitié des jeux publiés.
  return city ? `country:${country}/city:${city}` : null;
}

/** Les lignes d'un niveau donné, dans l'ordre reçu. */
export function rowsAtLevel(rows = [], level) {
  const target = normalizeLevel(level);
  return rows.filter(
    (row) => declaredLevel(row) === target && rowKey(row, target) !== null,
  );
}

/** La mesure d'une ligne : USD converti d'abord, valeur publiée sinon. */
export function measuredValue(row) {
  return finite(row?.valueUsd) ?? finite(row?.value) ?? finite(row?.population);
}

function seriesOf(row) {
  const year = finite(row?.year);
  return [
    text(row?.source) || 'inconnue',
    text(row?.measure) || text(row?.metric) || 'value',
    year === null ? 'na' : String(year),
    text(row?.currency) || text(row?.unit) || '',
  ].join('|');
}

function unitOf(row) {
  if (finite(row?.valueUsd) !== null) return 'USD';
  return text(row?.currency) || text(row?.unit) || '';
}

/**
 * Les groupes d'un niveau : un groupe par maille géographique, et dans chaque
 * groupe la série la plus large (celle qui porte le plus de lignes). Les autres
 * séries du groupe sont comptées, jamais additionnées : deux fournisseurs qui
 * publient le même territoire ne s'additionnent pas.
 */
export function aggregateAtLevel(rows = [], level) {
  const target = normalizeLevel(level);
  const rows_ = rowsAtLevel(rows, target);
  const groups = new Map();

  for (const row of rows_) {
    const value = measuredValue(row);
    if (value === null) continue;
    const key = rowKey(row, target);
    if (!key) continue;
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        level: target,
        country: text(row?.country).toUpperCase() || null,
        region: text(row?.regionCode ?? row?.region ?? row?.state) || null,
        city: text(row?.city ?? row?.commune ?? row?.locality) || null,
        label: text(row?.name ?? row?.label) || key,
        count: 0,
        series: new Map(),
      };
      groups.set(key, group);
    }
    group.count += 1;
    const seriesKey = seriesOf(row);
    let bucket = group.series.get(seriesKey);
    if (!bucket) {
      bucket = {
        key: seriesKey,
        source: text(row?.source) || null,
        measure: text(row?.measure) || text(row?.metric) || null,
        year: finite(row?.year),
        unit: unitOf(row),
        value: 0,
        count: 0,
        lat: null,
        lon: null,
        best: -Infinity,
        name: text(row?.name ?? row?.label) || null,
      };
      group.series.set(seriesKey, bucket);
    }
    bucket.value += value;
    bucket.count += 1;
    // La position d'un groupe est celle d'une ligne réellement publiée : le plus
    // gros contributeur de la série. Jamais un barycentre calculé.
    if (value > bucket.best) {
      bucket.best = value;
      bucket.lat = finite(row?.lat);
      bucket.lon = finite(row?.lon);
      bucket.name = text(row?.name ?? row?.label) || bucket.name;
    }
  }

  const result = [];
  for (const group of groups.values()) {
    const series = [...group.series.values()].sort(
      (left, right) => right.count - left.count || right.value - left.value,
    );
    const chosen = series[0];
    if (!chosen) continue;
    result.push({
      key: group.key,
      level: group.level,
      country: group.country,
      region: group.region,
      city: group.city,
      label: chosen.name || group.label,
      lat: chosen.lat,
      lon: chosen.lon,
      value: chosen.value,
      unit: chosen.unit,
      year: chosen.year,
      source: chosen.source,
      measure: chosen.measure,
      count: chosen.count,
      rows: group.count,
      series: series.length,
      // Plus d'une série : le groupe se lit par fournisseur, pas comme un total.
      mixedSeries: series.length > 1,
    });
  }

  return {
    level: target,
    available: result.length > 0,
    rows: result.length,
    groups: result,
  };
}

/**
 * Remonter des lignes fines vers un niveau plus grossier.
 *
 * `complete` est la seule chose qui autorise une somme : un appelant qui n'a pas
 * vérifié que les villes couvrent tout le pays ne fabrique pas un total. Sans
 * cette preuve la réponse est `value: null` avec sa raison.
 */
export function rollUp(rows = [], { level, complete = false } = {}) {
  const target = normalizeLevel(level);
  const usable = (rows || []).filter((row) => measuredValue(row) !== null);
  if (!usable.length)
    return { level: target, value: null, rows: 0, reason: 'no_rows' };
  if (!complete)
    return {
      level: target,
      value: null,
      rows: usable.length,
      reason: 'partition_incomplete',
    };
  const series = new Set(usable.map(seriesOf));
  if (series.size > 1)
    return {
      level: target,
      value: null,
      rows: usable.length,
      reason: 'mixed_series',
    };
  const unit = unitOf(usable[0]);
  const value = usable.reduce((sum, row) => sum + measuredValue(row), 0);
  return {
    level: target,
    value,
    unit,
    rows: usable.length,
    reason: null,
  };
}

/**
 * La fenêtre d'une caméra, en degrés. Cesium rend ses `Rectangle` en radians
 * et rend parfois une fenêtre qui fait le tour du globe (`west > east`) : cette
 * dernière ne décrit aucune vue et n'est donc pas retournée.
 */
export function viewRectangleDegrees(rectangle) {
  if (!rectangle) return null;
  const toDegrees = (radians) => (Number(radians) * 180) / Math.PI;
  const west = toDegrees(rectangle.west);
  const south = toDegrees(rectangle.south);
  const east = toDegrees(rectangle.east);
  const north = toDegrees(rectangle.north);
  if (![west, south, east, north].every(Number.isFinite)) return null;
  if (west >= east) return null;
  return { west, south, east, north };
}

/** La fenêtre couverte par des lignes placées, ou null s'il n'y en a aucune. */
export function bboxOf(rows = []) {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  let placed = 0;
  for (const row of rows) {
    const lat = finite(row?.lat);
    const lon = finite(row?.lon);
    if (lat === null || lon === null) continue;
    placed += 1;
    west = Math.min(west, lon);
    east = Math.max(east, lon);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  return placed ? { west, south, east, north } : null;
}

export function bboxContains(bbox, lat, lon) {
  if (!bbox) return true;
  const y = finite(lat);
  const x = finite(lon);
  if (x === null || y === null) return false;
  return x >= bbox.west && x <= bbox.east && y >= bbox.south && y <= bbox.north;
}

/** Les lignes visibles dans une fenêtre ; une fenêtre absente ne filtre rien. */
export function filterByBbox(rows = [], bbox) {
  if (!bbox) return rows.slice();
  return rows.filter((row) => bboxContains(bbox, row?.lat, row?.lon));
}

/**
 * La heatmap d'un niveau fin : un poids par maille, normalisé sur la plus
 * grande valeur placée. Un poids de 1 est la maille la plus dense, un poids de 0
 * une maille mesurée mais vide — la couleur la plus froide, pas une absence.
 */
export function heatCells(rows = [], { level = 'city' } = {}) {
  const target = normalizeLevel(level);
  const seen = new Map();
  for (const row of rowsAtLevel(rows, target)) {
    const value = measuredValue(row);
    if (value === null || value <= 0) continue;
    const key = rowKey(row, target);
    const lat = finite(row?.lat);
    const lon = finite(row?.lon);
    if (!key || lat === null || lon === null) continue;
    const previous = seen.get(key);
    if (previous && previous.value >= value) continue;
    seen.set(key, {
      key,
      level: target,
      lat,
      lon,
      value,
      label: text(row?.name ?? row?.label) || key,
      country: text(row?.country).toUpperCase() || null,
      source: text(row?.source) || null,
    });
  }
  const cells = [...seen.values()];
  const max = cells.reduce((top, cell) => Math.max(top, cell.value), 0);
  return cells
    .map((cell) => ({
      ...cell,
      weight: max > 0 ? Math.min(1, cell.value / max) : 0,
    }))
    .sort((left, right) => right.value - left.value);
}

/**
 * Ce qu'un niveau fin doit demander à la caméra pour se redessiner : on ne
 * re-rend que si le zoom a changé de niveau, ou si la fenêtre a bougé de plus
 * d'un quart — un globe qui tremble ne repeint pas 40 000 points.
 */
export function shouldRedraw(previous, next) {
  if (!previous || !next) return true;
  if (previous.level !== next.level) return true;
  const a = previous.bbox;
  const b = next.bbox;
  if (!a || !b) return Boolean(a) !== Boolean(b);
  const width = Math.max(a.east - a.west, 1e-6);
  const height = Math.max(a.north - a.south, 1e-6);
  const movedLon = Math.abs((a.west + a.east) / 2 - (b.west + b.east) / 2);
  const movedLat = Math.abs((a.south + a.north) / 2 - (b.south + b.north) / 2);
  return (
    movedLon > width * 0.25 ||
    movedLat > height * 0.25 ||
    Math.abs(width - (b.east - b.west)) > width * 0.3 ||
    Math.abs(height - (b.north - b.south)) > height * 0.3
  );
}
