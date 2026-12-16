/* ATLAS — moteur générique du lieu augmenté.
 *
 * Zéro liste de couches, zéro liste de communes ou de pays, zéro table de
 * correspondance de noms de champs. Le moteur découvre :
 * - les pivots par les services enregistrés (géocodage inverse, etc.) ;
 * - le schéma de chaque couche dans ses propres données (champs, types,
 *   formes des valeurs, géométrie, rayon de proximité) ou dans une
 *   déclaration `schema` portée par la couche ;
 * - les associations par égalité de clé normalisée, appartenance d'un point
 *   à une géométrie, proximité en mètres, géocodage direct, découpage
 *   d'adresse, résolution par nom (géocodage, recherche web, croisement),
 *   puis analyse par IA quand elle est disponible.
 *
 * Chaque association rend son chemin, sa confiance, sa source et sa date.
 * Un résultat vide dit pourquoi. Un rapprochement partiel est écrit comme tel.
 */
(function (root) {
  'use strict';

  const DEFAULT_PROXIMITY_M = 2000;
  const SCHEMA_SAMPLE = 5000;
  const TEXT_ROWS_SMALL = 200;
  const TEXT_ROWS_FILTERED = 25;
  const MATCH_DISPLAY = 8;
  const CROSS_INDEX_LIMIT = 20000;
  const AI_DISAGREEMENT_RADIUS_M = 25000;
  const R_EARTH = 6371008.8;

  const pivotServices = [];
  const geocoders = [];
  const webNameSearches = [];
  const fluxProviders = [];
  const aiServices = [];
  const schemaCache = new WeakMap();

  const nowIso = () => new Date().toISOString();
  const normType = value =>
    String(value || '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');

  /** Identifiant normalisé : majuscules, sans accents ni séparateurs, zéros
   * de tête retirés dans chaque groupe de chiffres. */
  function normalizeKey(value) {
    if (value == null || typeof value === 'boolean' || typeof value === 'object') return '';
    const text = String(value)
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase();
    const tokens = text.match(/[A-Z0-9]+/g) || [];
    return tokens
      .map(token => (/^\d+$/.test(token) ? token.replace(/^0+/, '') || '0' : token))
      .join('');
  }

  function isUrl(value) {
    return /^https?:\/\//i.test(String(value || '').trim());
  }

  function isDateText(value) {
    const text = String(value || '').trim();
    return /^\d{4}[-/]\d{2}([-/]\d{2})?([T ].*)?$/.test(text) ||
      /^\d{1,2}[/-]\d{1,2}[/-]\d{4}$/.test(text) ||
      /^(1[5-9]\d{2}|20\d{2})$/.test(text);
  }

  /** Forme générique d'une valeur : code numérique, code alphanumérique,
   * nom court, ou null quand ce n'est pas une clé possible. */
  function shapeOf(value) {
    if (value == null || typeof value === 'object' || typeof value === 'boolean') return null;
    const raw = String(value).trim();
    if (!raw || raw.length > 90 || isUrl(raw) || isDateText(raw)) return null;
    const norm = normalizeKey(raw);
    if (!norm || norm.length < 1) return null;
    if (/^\d+$/.test(norm) && raw.replace(/[^0-9]/g, '').length >= 2 && norm.length <= 14) return 'digits';
    if (/[0-9]/.test(norm) && /^[A-Z0-9]+$/.test(norm) && norm.length >= 2 && norm.length <= 32 &&
      raw.split(/\s+/).length <= 4) return 'code';
    if (/^[A-Z]+$/.test(norm) && raw.split(/\s+/).length <= 6 && norm.length <= 60) return 'name';
    return null;
  }

  function radians(d) { return (d * Math.PI) / 180; }
  function haversineM(lat1, lon1, lat2, lon2) {
    const q = Math.sin(radians(lat2 - lat1) / 2) ** 2 +
      Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(radians(lon2 - lon1) / 2) ** 2;
    return 2 * R_EARTH * Math.asin(Math.sqrt(Math.min(1, q)));
  }

  function isPair(value) {
    if (!Array.isArray(value) || value.length < 2) return false;
    const lon = Number(value[0]), lat = Number(value[1]);
    return Number.isFinite(lon) && Number.isFinite(lat) &&
      Math.abs(lon) <= 180 && Math.abs(lat) <= 90;
  }

  /** Anneaux ou lignes [lon, lat] trouvés dans les données d'un enregistrement,
   * sans connaître le nom du champ qui les porte. */
  function ringsFromValue(value, depth = 0) {
    if (!Array.isArray(value) || depth > 7) return null;
    if (isPair(value)) return [[[Number(value[0]), Number(value[1])]]];
    if (!value.length) return null;
    if (Array.isArray(value[0]) && isPair(value[0])) {
      const ring = [];
      for (const item of value) {
        if (!isPair(item)) return null;
        ring.push([Number(item[0]), Number(item[1])]);
      }
      return ring.length >= 2 ? [ring] : null;
    }
    let out = null;
    for (const item of value) {
      const sub = ringsFromValue(item, depth + 1);
      if (sub && sub.length) out = (out || []).concat(sub);
    }
    return out;
  }

  function shapeRings(record) {
    if (!record || typeof record !== 'object') return null;
    if (record.geometry && typeof record.geometry === 'object' && Array.isArray(record.geometry.coordinates)) {
      const rings = ringsFromValue(record.geometry.coordinates, 0);
      if (rings && rings.length) return rings;
    }
    for (const key of Object.keys(record)) {
      const value = record[key];
      if (!Array.isArray(value)) continue;
      const rings = ringsFromValue(value, 0);
      if (rings && rings.length) return rings;
    }
    return null;
  }

  function ringContains(ring, lon, lat) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1];
      const xj = ring[j][0], yj = ring[j][1];
      if (((yi > lat) !== (yj > lat)) && (lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi)) {
        inside = !inside;
      }
    }
    return inside;
  }

  function ringsBox(rings) {
    let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
    for (const ring of rings) {
      for (const [lon, lat] of ring) {
        if (lon < minLon) minLon = lon;
        if (lon > maxLon) maxLon = lon;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
      }
    }
    return { minLon, minLat, maxLon, maxLat };
  }

  function pointInRings(rings, lon, lat) {
    if (!rings || !rings.length) return false;
    const box = ringsBox(rings);
    if (lon < box.minLon || lon > box.maxLon || lat < box.minLat || lat > box.maxLat) return false;
    let inside = false;
    for (const ring of rings) if (ringContains(ring, lon, lat)) inside = !inside;
    return inside;
  }

  function segmentDistanceM(lat1, lon1, lat2, lon2, lat, lon) {
    const kx = 111320 * Math.cos(radians(lat));
    const ky = 110540;
    const ax = (lon1 - lon) * kx, ay = (lat1 - lat) * ky;
    const bx = (lon2 - lon) * kx, by = (lat2 - lat) * ky;
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
    return Math.hypot(ax + t * dx, ay + t * dy);
  }

  function distanceToRingsM(rings, lat, lon) {
    let best = Infinity;
    for (const ring of rings) {
      for (let i = 1; i < ring.length; i += 1) {
        const d = segmentDistanceM(ring[i - 1][1], ring[i - 1][0], ring[i][1], ring[i][0], lat, lon);
        if (d < best) best = d;
      }
    }
    return Number.isFinite(best) ? best : null;
  }

  function scalarEntries(record) {
    const out = [];
    if (!record || typeof record !== 'object') return out;
    for (const [key, value] of Object.entries(record)) {
      if (value == null || typeof value === 'object') continue;
      out.push([key, value]);
    }
    return out;
  }

  function fieldShapeSummary(values) {
    const shapes = new Map();
    let dateLike = 0;
    let urlLike = 0;
    for (const raw of values) {
      const text = String(raw ?? '').trim();
      if (!text) continue;
      if (isUrl(text)) { urlLike += 1; continue; }
      if (isDateText(text)) { dateLike += 1; continue; }
      const shape = shapeOf(raw);
      if (shape) shapes.set(shape, (shapes.get(shape) || 0) + 1);
    }
    return { shapes, dateLike, urlLike, total: values.filter(v => String(v ?? '').trim()).length };
  }

  /** Schéma lu dans les données de la couche : champs, types, clés candidates,
   * géométrie, rayon. Une déclaration `meta.schema` est lue en priorité. */
  function inferSchema(records, meta = {}) {
    const list = Array.isArray(records) ? records : [];
    const declared = meta.schema && typeof meta.schema === 'object' ? meta.schema : null;
    const limit = declared?.sample ? Math.min(list.length, Number(declared.sample) || SCHEMA_SAMPLE) : Math.min(list.length, SCHEMA_SAMPLE);
    const fields = new Map();
    const numeric = new Map();
    const stringFields = new Map();
    for (let i = 0; i < limit; i += 1) {
      const record = list[i];
      if (!record || typeof record !== 'object') continue;
      for (const [key, value] of scalarEntries(record)) {
        if (typeof value === 'object') continue;
        let info = fields.get(key);
        if (!info) {
          info = { name: key, types: new Set(), values: [], nonEmpty: 0 };
          fields.set(key, info);
        }
        info.types.add(typeof value);
        if (String(value ?? '').trim() !== '') {
          info.nonEmpty += 1;
          if (info.values.length < 80) info.values.push(value);
        }
        if (typeof value === 'number' && Number.isFinite(value)) {
          let num = numeric.get(key);
          if (!num) { num = { min: Infinity, max: -Infinity, n: 0, fractional: 0 }; numeric.set(key, num); }
          if (value < num.min) num.min = value;
          if (value > num.max) num.max = value;
          num.n += 1;
          if (!Number.isInteger(value)) num.fractional += 1;
        }
        if (typeof value === 'string' && String(value).trim()) {
          if (!stringFields.has(key)) stringFields.set(key, []);
          const bucket = stringFields.get(key);
          if (bucket.length < 120) bucket.push(value);
        }
      }
    }

    const fieldList = [];
    const keys = [];
    const textFields = [];
    const dateFields = [];
    for (const [name, info] of fields) {
      const summary = fieldShapeSummary(info.values);
      const type = info.types.size > 1 ? 'mixed' : [...info.types][0] || 'unknown';
      const descriptor = { name, type, filled: info.nonEmpty, shapes: Object.fromEntries(summary.shapes) };
      fieldList.push(descriptor);
      const declaredKey = declared?.keys?.find(k => k && k.field === name);
      if (declaredKey) {
        const shape = summary.shapes.size === 1 ? [...summary.shapes.keys()][0] : shapeOf(info.values[0]);
        keys.push({ field: name, type: declaredKey.type || null, shape: shape || null, declared: true });
        continue;
      }
      if (declared?.keys) continue;
      const nonEmpty = summary.total;
      if (!nonEmpty) continue;
      const shapeEntries = [...summary.shapes.entries()].filter(([s]) => s === 'digits' || s === 'code');
      if (shapeEntries.length === 1 && shapeEntries[0][1] >= nonEmpty * 0.95 && summary.dateLike === 0 &&
        summary.urlLike === 0 && type === 'string') {
        keys.push({ field: name, type: null, shape: shapeEntries[0][0], declared: false });
        continue;
      }
      const looksName = [...summary.shapes.entries()].some(([s]) => s === 'name');
      if (type === 'string' && !declared?.keys && looksName && summary.urlLike === 0) {
        textFields.push({ field: name, kind: 'name' });
      } else if (type === 'string' && !declared?.keys && summary.dateLike === 0 && summary.urlLike === 0 &&
        info.values.some(v => String(v).length >= 3)) {
        textFields.push({ field: name, kind: 'text' });
      }
      if (summary.dateLike > nonEmpty * 0.5) dateFields.push(name);
    }

    let spatial = null;
    if (declared?.spatial) {
      spatial = { ...declared.spatial };
    } else {
      let shapeHits = 0;
      const probe = Math.min(list.length, 40);
      for (let i = 0; i < probe; i += 1) if (shapeRings(list[i])) shapeHits += 1;
      if (shapeHits && shapeHits >= Math.max(1, Math.ceil(probe * 0.5))) {
        spatial = { kind: 'shape' };
      } else {
        const latFields = [], lonFields = [];
        const frac = (name, num) => (num.n ? num.fractional / num.n : 0);
        for (const [name, num] of numeric) {
          if (!num.n) continue;
          if (num.min >= -90 && num.max <= 90 && (num.max > num.min || frac(name, num) > 0)) latFields.push(name);
          if (num.min >= -180 && num.max <= 180 && (num.max > num.min || frac(name, num) > 0)) lonFields.push(name);
        }
        let best = null;
        for (const a of latFields) {
          for (const b of lonFields) {
            if (a === b) continue;
            const na = numeric.get(a), nb = numeric.get(b);
            const fa = frac(a, na), fb = frac(b, nb);
            if (!fa && !fb) continue;
            const score = (fa + fb) * 100 +
              Math.min(na.max - na.min, 90) / 90 + Math.min(nb.max - nb.min, 180) / 180;
            if (!best || score > best.score) best = { score, latField: a, lonField: b };
          }
        }
        if (best) spatial = { kind: 'point', latField: best.latField, lonField: best.lonField };
      }
    }

    const pas = Number(meta.desc?.maille?.pas);
    const declaredRadius = Number(declared?.proximityM ?? meta.desc?.proximityM);
    const proximityM = Number.isFinite(declaredRadius) && declaredRadius > 0
      ? declaredRadius
      : Number.isFinite(pas) && pas > 0
        ? Math.max(50, pas * 111320 * Math.SQRT1_2)
        : DEFAULT_PROXIMITY_M;

    const joinable = Boolean(keys.length || spatial || textFields.length);
    return {
      fields: fieldList,
      keys,
      textFields,
      dateFields,
      spatial,
      proximityM,
      declared: Boolean(declared),
      inspected: limit,
      total: list.length,
      complete: limit >= list.length,
      joinable,
      unjoinableReason: joinable ? null : 'aucune clé, aucune géométrie et aucun texte résoluble dans les données',
    };
  }

  function schemaFor(records, meta = {}) {
    if (meta.schema) return inferSchema(records, meta);
    if (records && typeof records === 'object') {
      const cached = schemaCache.get(records);
      if (cached) return cached;
      const schema = inferSchema(records, meta);
      schemaCache.set(records, schema);
      return schema;
    }
    return inferSchema(records, meta);
  }

  function recordPoint(record, schema) {
    if (!schema?.spatial || schema.spatial.kind !== 'point') return null;
    const lat = Number(record?.[schema.spatial.latField]);
    const lon = Number(record?.[schema.spatial.lonField]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    return { lat, lon };
  }

  function compatibleKey(layerKey, pivotKey) {
    const lt = normType(layerKey.type), pt = normType(pivotKey.type);
    if (lt && pt && lt === pt) return true;
    if (lt || pt) {
      // Une clé déclarée avec un type ne rencontre que le même type, ou une
      // clé sans type dont la forme est identique.
      if (lt && pt) return false;
    }
    const ls = layerKey.shape || shapeOf(layerKey.sample);
    const ps = pivotKey.shape || shapeOf(pivotKey.value);
    return Boolean(ls && ps && ls === ps);
  }

  function keyMatch(record, schema, pivot) {
    for (const layerKey of schema.keys || []) {
      const value = record?.[layerKey.field];
      if (value == null || typeof value === 'object' || typeof value === 'boolean') continue;
      const norm = normalizeKey(value);
      if (!norm) continue;
      const shape = layerKey.shape || shapeOf(value);
      for (const pivotKey of pivot?.keys || []) {
        const pnorm = pivotKey.norm || normalizeKey(pivotKey.value);
        if (!pnorm || norm !== pnorm) continue;
        if (!compatibleKey({ ...layerKey, shape, sample: value }, { ...pivotKey, shape: pivotKey.shape || shapeOf(pivotKey.value) })) continue;
        const bothTyped = Boolean(layerKey.type && pivotKey.type && normType(layerKey.type) === normType(pivotKey.type));
        return {
          mode: 'cle',
          op: 'egalite',
          field: layerKey.field,
          value: String(value),
          pivotType: pivotKey.type || null,
          detail: `${layerKey.field} = ${pivotKey.value}${pivotKey.type ? ' (' + pivotKey.type + ')' : ''}`,
          confidence: layerKey.declared && bothTyped ? 1 : layerKey.declared ? 0.95 : 0.85,
        };
      }
    }
    return null;
  }

  function proximityMatch(record, schema, lat, lon) {
    const radius = schema.proximityM || DEFAULT_PROXIMITY_M;
    const point = recordPoint(record, schema);
    let distance = null;
    if (point) distance = haversineM(lat, lon, point.lat, point.lon);
    else {
      const rings = schema.spatial?.kind === 'shape' || !schema.spatial ? shapeRings(record) : null;
      if (rings) distance = distanceToRingsM(rings, lat, lon);
    }
    if (distance == null || distance > radius) return null;
    const ratio = Math.max(0, 1 - distance / radius);
    return {
      mode: 'geometrie',
      op: 'proximite',
      distanceM: Math.round(distance),
      detail: `${Math.round(distance)} m (rayon déclaré ${Math.round(radius)} m)`,
      confidence: Math.round((0.55 + 0.4 * ratio) * 100) / 100,
    };
  }

  /** Association synchrone : clé déclarée, contenance, proximité. */
  function joinRecord(record, schema, pivot) {
    const lat = Number(pivot?.lat), lon = Number(pivot?.lon);
    const byKey = keyMatch(record, schema, pivot);
    if (byKey) return byKey;
    if (schema.spatial?.kind === 'shape' || (!schema.spatial && shapeRings(record))) {
      const rings = shapeRings(record);
      if (rings && Number.isFinite(lat) && Number.isFinite(lon) && pointInRings(rings, lon, lat)) {
        return {
          mode: 'geometrie',
          op: 'contenance',
          detail: 'point contenu dans la géométrie',
          confidence: 1,
        };
      }
    }
    if (Number.isFinite(lat) && Number.isFinite(lon) && schema.spatial) {
      const near = proximityMatch(record, schema, lat, lon);
      if (near) return near;
    }
    return null;
  }

  /* ---------- adresses et noms : heuristiques génériques ---------- */

  function looksLikeAddress(text) {
    const s = String(text || '').trim();
    return s.length >= 8 && /\d/.test(s) && /[A-Za-zÀ-ÿ]{2,}/.test(s) && !isUrl(s);
  }

  /** Découpage d'adresse sans dictionnaire de pays : numéro, voie, code
   * postal (groupe de 4 à 6 chiffres), localité (segment autour ou dernier). */
  function parseAddress(text) {
    const raw = String(text || '').trim();
    if (!raw) return null;
    const parts = raw.split(/[;,]/).map(s => s.trim()).filter(Boolean);
    const numbered = raw.match(/^\s*(\d{1,5}(?:\s?(?:bis|ter|quater|[a-z]))?)\s+(.+)$/i);
    const number = numbered ? numbered[1].trim() : null;
    const withoutNumber = numbered ? numbered[2] : raw;
    const postals = [...raw.matchAll(/\b(\d{4,6}[A-Z]?)\b/g)].map(m => m[1]);
    const postal = postals.length ? postals[postals.length - 1] : null;
    let locality = null;
    if (postal) {
      const after = raw.slice(raw.indexOf(postal) + postal.length).replace(/^[\s,;-]+/, '');
      if (after) locality = after.split(/[;,]/)[0].trim();
    }
    if (!locality && parts.length > 1) locality = parts[parts.length - 1];
    if (!locality && !numbered && parts.length === 1 && !/\d/.test(raw)) locality = raw;
    let route = withoutNumber;
    if (postal) route = route.split(postal)[0];
    route = route.replace(/^[\s,;-]+|[\s,;-]+$/g, '').replace(/[;,]\s*$/, '').trim() || null;
    const tokens = (raw.match(/[A-Za-z0-9À-ÿ'’-]+/g) || []).filter(t => t.length >= 2);
    return {
      raw,
      number,
      route,
      postal,
      locality,
      tokens,
      normalized: normalizeKey(raw),
    };
  }

  function tokenCandidates(parsed) {
    const out = [];
    if (!parsed) return out;
    if (parsed.postal) out.push({ type: 'postal-code', value: parsed.postal });
    if (parsed.locality) out.push({ type: 'place-name', value: parsed.locality });
    const tokens = parsed.tokens || [];
    if (tokens.length) out.push({ type: 'place-name', value: tokens[tokens.length - 1] });
    if (tokens.length > 1) out.push({ type: 'place-name', value: tokens.slice(1).join(' ') });
    const seen = new Set();
    return out.filter(k => {
      const key = normType(k.type) + ':' + normalizeKey(k.value);
      if (!normalizeKey(k.value) || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function keyAgainstPivot(candidate, pivot, { includeNames = true } = {}) {
    const norm = normalizeKey(candidate.value);
    if (!norm) return null;
    const shape = shapeOf(candidate.value);
    for (const pivotKey of pivot?.keys || []) {
      const pnorm = pivotKey.norm || normalizeKey(pivotKey.value);
      if (!pnorm || pnorm !== norm) continue;
      const pshape = pivotKey.shape || shapeOf(pivotKey.value);
      const explicit = candidate.type && pivotKey.type && normType(candidate.type) === normType(pivotKey.type);
      if (!explicit && !(shape && pshape && shape === pshape)) continue;
      if (!includeNames && (shape === 'name' || normType(candidate.type).includes('name'))) continue;
      return pivotKey;
    }
    return null;
  }

  function extractDates(record, schema) {
    const out = [];
    const seen = new Set();
    const add = (date, year, label) => {
      const key = date + '|' + label;
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ date, year, label });
    };
    for (const [key, value] of scalarEntries(record)) {
      if (typeof value === 'boolean') continue;
      const text = String(value).trim();
      if (!text || text.length > 240 || isUrl(text)) continue;
      let m = text.match(/\b(1[5-9]\d{2}|20\d{2})[-/](\d{2})[-/](\d{2})/);
      if (m) { add(`${m[1]}-${m[2]}-${m[3]}`, Number(m[1]), text.slice(0, 100)); continue; }
      m = text.match(/^\s*(1[5-9]\d{2}|20\d{2})\s*$/);
      if (m) { add(m[1], Number(m[1]), text); continue; }
      m = text.match(/\b(\d{1,2})[/-](\d{1,2})[/-](1[5-9]\d{2}|20\d{2})\b/);
      if (m) { add(`${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`, Number(m[3]), text.slice(0, 100)); continue; }
      if (text.length <= 140 && !schema?.dateFields?.includes(key)) {
        const years = [...text.matchAll(/\b(1[5-9]\d{2}|20\d{2})\b/g)].map(x => Number(x[1]));
        for (const year of [...new Set(years)]) add(String(year), year, text.slice(0, 100));
      }
    }
    return out;
  }

  function labelForRecord(record, schema) {
    if (!record || typeof record !== 'object') return 'Enregistrement';
    if (typeof record.label === 'string' && record.label.trim()) return record.label.trim();
    if (typeof record.name === 'string' && record.name.trim()) return record.name.trim();
    if (typeof record.title === 'string' && record.title.trim()) return record.title.trim();
    const keyFields = new Set((schema?.keys || []).map(key => key.field));
    for (const field of schema?.textFields || []) {
      if (keyFields.has(field.field)) continue;
      const value = record[field.field];
      if (typeof value === 'string' && value.trim()) return value.trim().slice(0, 140);
    }
    for (const [key, value] of scalarEntries(record)) {
      if (typeof value === 'string' && value.trim() && !isUrl(value) && value.length <= 140) return value.trim();
    }
    return 'Enregistrement';
  }

  function recordPayload(record, schema, limit = 12) {
    const out = [];
    for (const [key, value] of scalarEntries(record)) {
      if (typeof value === 'boolean') continue;
      if (typeof value === 'number' && !Number.isFinite(value)) continue;
      const text = String(value).trim();
      if (!text || text.length > 180) continue;
      if (schema?.spatial && (key === schema.spatial.latField || key === schema.spatial.lonField)) continue;
      out.push({ key, value: text });
      if (out.length >= limit) break;
    }
    return out;
  }

  /** Association d'un enregistrement sans coordonnées : géocodage direct,
   * découpage d'adresse, résolution par nom (géocodage, web, croisement),
   * puis analyse par IA. Chaque tentative est tracée. */
  async function associateTextRecord(record, schema, pivot, options = {}) {
    const services = options.services || { geocoders, webNameSearches, aiServices };
    const radius = Math.max(schema.proximityM || DEFAULT_PROXIMITY_M, Number(options.textRadiusM) || 0);
    const attempts = [];
    const lat = Number(pivot?.lat), lon = Number(pivot?.lon);
    const texts = [];
    const seenTexts = new Set();
    const fieldOrder = [];
    const fields = (schema.textFields || []).map(f => f.field);
    for (const field of fields) {
      const value = record?.[field];
      if (typeof value !== 'string') continue;
      const text = value.trim();
      if (text.length < 2 || text.length > 240 || isUrl(text) || isDateText(text) || seenTexts.has(text)) continue;
      seenTexts.add(text);
      texts.push({ field, text });
    }
    // Les adresses d'abord (texte avec chiffre et lettres), puis les noms.
    texts.sort((a, b) => Number(looksLikeAddress(b.text)) - Number(looksLikeAddress(a.text)) || b.text.length - a.text.length);

    const tryGeocoders = async (query) => {
      const found = [];
      for (const geocoder of services.geocoders || []) {
        const started = nowIso();
        try {
          const answer = await geocoder.search(query, { pivot, signal: options.signal });
          const results = Array.isArray(answer?.results) ? answer.results : Array.isArray(answer) ? answer : [];
          attempts.push({
            step: 'geocodage', service: geocoder.label || geocoder.id, status: results.length ? 'ok' : (answer?.status || 'vide'),
            query, url: answer?.url || geocoder.url || null, count: results.length, at: started, reason: answer?.reason || null,
          });
          for (const result of results) found.push({ ...result, service: geocoder.label || geocoder.id, serviceId: geocoder.id });
        } catch (error) {
          attempts.push({
            step: 'geocodage', service: geocoder.label || geocoder.id, status: 'indisponible',
            query, url: geocoder.url || null, count: 0, at: started, reason: String(error?.message || error).slice(0, 160),
          });
        }
      }
      return found;
    };

    const scoreCandidate = result => {
      if (!Number.isFinite(Number(result?.lat)) || !Number.isFinite(Number(result?.lon))) return null;
      let distanceM = null;
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        distanceM = haversineM(lat, lon, Number(result.lat), Number(result.lon));
      }
      let byKey = null;
      for (const key of result.keys || []) {
        const matched = keyAgainstPivot(key, pivot);
        if (matched) { byKey = { key, matched }; break; }
      }
      const near = distanceM != null && distanceM <= radius;
      if (!byKey && !near) return { rejected: true, distanceM };
      return { byKey, distanceM, near };
    };

    for (const { field, text } of texts) {
      if (options.signal?.aborted) return { match: null, attempts };
      const isAddress = looksLikeAddress(text);
      if (isAddress) {
        const parsed = parseAddress(text);
        const directKeys = tokenCandidates(parsed);
        for (const key of directKeys) {
          const matched = keyAgainstPivot(key, pivot);
          if (matched) {
            attempts.push({
              step: 'adresse-rattachee', status: 'ok', field, query: text,
              reason: `${key.type} « ${key.value} » correspond au pivot « ${matched.label || matched.value} » (${matched.type || 'clé'})`,
            });
            return {
              match: {
                mode: 'adresse-rattachee',
                op: 'adresse',
                field,
                detail: `adresse découpée : ${key.type} ${key.value} = pivot (${parsed.route || 'voie non isolée'}${parsed.postal ? ', ' + parsed.postal : ''})`,
                confidence: 0.62,
              },
              attempts,
            };
          }
        }
        const geo = await tryGeocoders(text);
        for (const result of geo) {
          const scored = scoreCandidate(result);
          if (!scored || scored.rejected) continue;
          const confidence = scored.byKey ? 0.85 : Math.round((0.8 - 0.25 * Math.min(1, scored.distanceM / radius)) * 100) / 100;
          return {
            match: {
              mode: 'geocodage',
              op: 'adresse',
              field,
              detail: `adresse géocodée par ${result.service} · ${result.label || ''} · ${Math.round(scored.distanceM)} m` +
                (result.url ? ` · ${result.url}` : ''),
              url: result.url || null,
              confidence,
            },
            attempts,
          };
        }
        // Croisement avec une autre source qui porte déjà cette voie ou commune.
        const crossed = options.crossLookup?.(parsed.locality || parsed.route || text);
        if (crossed) {
          const scored = scoreCandidate(crossed);
          if (scored && !scored.rejected) {
            attempts.push({ step: 'adresse-croisee', status: 'ok', field, query: text, reason: `croisé avec ${crossed.source || 'couche chargée'}` });
            return {
              match: {
                mode: 'adresse-croisee',
                op: 'adresse',
                field,
                detail: `adresse rattachée par croisement avec ${crossed.source || 'une couche chargée'} · ${crossed.label || ''}`,
                confidence: 0.6,
              },
              attempts,
            };
          }
        }
        attempts.push({ step: 'adresse', status: 'partiel', field, query: text, reason: 'adresse découpée mais ni géocodage ni code/localité du pivot' });
      }

      // Résolution par nom.
      const nameKey = { type: 'place-name', value: text };
      const directName = keyAgainstPivot(nameKey, pivot, { includeNames: true });
      if (directName) {
        attempts.push({ step: 'nom', status: 'ok', field, query: text, reason: `nom égal au pivot « ${directName.label || directName.value} »` });
        return {
          match: {
            mode: 'nom',
            op: 'egalite',
            field,
            detail: `nom « ${text} » = pivot (${directName.type || 'nom'})`,
            confidence: 0.8,
          },
          attempts,
        };
      }
      const geo = await tryGeocoders(text);
      for (const result of geo) {
        const scored = scoreCandidate(result);
        if (!scored || scored.rejected) continue;
        return {
          match: {
            mode: 'nom',
            op: 'nom',
            field,
            detail: `nom géocodé par ${result.service} · ${result.label || text} · ${Math.round(scored.distanceM)} m` +
              (result.url ? ` · ${result.url}` : ''),
            url: result.url || null,
            confidence: 0.78,
          },
          attempts,
        };
      }
      for (const web of services.webNameSearches || []) {
        const started = nowIso();
        try {
          const answer = await web.search(text, { pivot, signal: options.signal });
          const results = Array.isArray(answer?.results) ? answer.results : [];
          attempts.push({
            step: 'recherche-web', service: web.label || web.id, status: results.length ? 'ok' : (answer?.status || 'vide'),
            query: text, url: answer?.url || web.url || null, count: results.length, at: started, reason: answer?.reason || null,
          });
          const ranked = [];
          for (const result of results) {
            if (!Number.isFinite(Number(result?.lat)) || !Number.isFinite(Number(result?.lon))) continue;
            const distanceM = Number.isFinite(lat) && Number.isFinite(lon)
              ? haversineM(lat, lon, Number(result.lat), Number(result.lon)) : null;
            ranked.push({ ...result, distanceM, service: web.label || web.id });
          }
          ranked.sort((a, b) => (a.distanceM ?? Infinity) - (b.distanceM ?? Infinity));
          const near = ranked.find(r => r.distanceM != null && r.distanceM <= radius) || ranked[0];
          if (near && near.distanceM != null && near.distanceM <= radius) {
            return {
              match: {
                mode: 'nom-web',
                op: 'nom',
                field,
                detail: `page web « ${near.title || text} » · ${Math.round(near.distanceM)} m` +
                  (near.url ? ` · ${near.url}` : ''),
                url: near.url || null,
                sourceLabel: near.service,
                extract: near.extract || null,
                confidence: 0.66,
              },
              attempts,
            };
          }
          if (near && ranked.length) {
            attempts.push({ step: 'nom-web', status: 'rejet', service: near.service, query: text, url: near.url || null, reason: `page trouvée à ${Math.round(near.distanceM)} m du pivot (hors rayon ${Math.round(radius)} m)` });
          }
        } catch (error) {
          attempts.push({
            step: 'recherche-web', service: web.label || web.id, status: 'indisponible', query: text,
            url: web.url || null, at: started, reason: String(error?.message || error).slice(0, 160),
          });
        }
      }
      const crossed = options.crossLookup?.(text);
      if (crossed) {
        const scored = scoreCandidate(crossed);
        if (scored && !scored.rejected) {
          attempts.push({ step: 'nom-croise', status: 'ok', field, query: text, reason: `nom croisé avec ${crossed.source || 'une couche chargée'}` });
          return {
            match: {
              mode: 'nom-croise',
              op: 'nom',
              field,
              detail: `nom rattaché par croisement avec ${crossed.source || 'une couche chargée'} · ${crossed.label || ''}`,
              confidence: 0.6,
            },
            attempts,
          };
        }
      }
    }

    // Analyse par IA quand les chemins précédents ne tranchent pas.
    const mainText = texts[0]?.text || labelForRecord(record, schema);
    for (const ai of services.aiServices || []) {
      const started = nowIso();
      try {
        const answer = await ai.resolve(mainText, {
          record, schema, pivot, attempts,
          candidates: (pivot?.keys || []).slice(0, 12).map(k => ({ type: k.type, value: k.value, label: k.label })),
        });
        attempts.push({
          step: 'ia', service: ai.label || ai.id, status: answer?.available ? (answer.proposals?.length ? 'ok' : 'vide') : 'indisponible',
          at: started, url: answer?.sourceUrl || answer?.endpoint || null, reason: answer?.reason || null,
        });
        if (answer?.available) {
          for (const proposal of answer.proposals || []) {
            if (!Number.isFinite(Number(proposal?.lat)) || !Number.isFinite(Number(proposal?.lon))) continue;
            const distanceM = Number.isFinite(lat) && Number.isFinite(lon)
              ? haversineM(lat, lon, Number(proposal.lat), Number(proposal.lon)) : null;
            let keyHit = null;
            for (const key of proposal.keys || []) {
              const matched = keyAgainstPivot(key, pivot);
              if (matched) { keyHit = matched; break; }
            }
            if (!keyHit && !(distanceM != null && distanceM <= radius)) continue;
            const rawConfidence = Number(proposal.confidence);
            const confidence = Math.round(Math.min(0.75, Number.isFinite(rawConfidence)
              ? rawConfidence > 1 ? rawConfidence / 100 : rawConfidence
              : 0.5) * 100) / 100;
            return {
              match: {
                mode: 'ia',
                op: 'analyse-ia',
                detail: `associé par analyse IA · ${proposal.justification || 'proposition du modèle'} · ` +
                  `modèle ${answer.model || 'inconnu'} · source lue ${proposal.sourceUrl || answer.sourceUrl || answer.endpoint || 'non citée'}` +
                  (distanceM != null ? ` · ${Math.round(distanceM)} m` : ''),
                url: proposal.sourceUrl || answer.sourceUrl || null,
                aiModel: answer.model || null,
                aiReadAt: answer.readAt || started,
                confidence,
              },
              attempts,
            };
          }
        }
      } catch (error) {
        attempts.push({
          step: 'ia', service: ai.label || ai.id, status: 'indisponible', at: started,
          url: ai.endpoint || null, reason: String(error?.message || error).slice(0, 160),
        });
      }
    }
    return { match: null, attempts };
  }

  /* ---------- synthèse du lieu ---------- */

  function buildCrossIndex(layers) {
    const index = new Map();
    let scanned = 0;
    let capped = false;
    outer: for (const layer of layers) {
      for (const record of layer.records || []) {
        if (++scanned > CROSS_INDEX_LIMIT) { capped = true; break outer; }
        const point = recordPoint(record, layer.schema) ||
          (record?.lat != null && record?.lon != null && Number.isFinite(Number(record.lat)) && Number.isFinite(Number(record.lon))
            ? { lat: Number(record.lat), lon: Number(record.lon) } : null);
        if (!point || Math.abs(point.lat) > 90 || Math.abs(point.lon) > 180) continue;
        const texts = new Set();
        if (typeof record.label === 'string') texts.add(record.label);
        if (typeof record.name === 'string') texts.add(record.name);
        for (const field of layer.schema?.textFields || []) {
          if (typeof record[field.field] === 'string') texts.add(record[field.field]);
        }
        for (const text of texts) {
          const clean = String(text).trim();
          if (clean.length < 3 || clean.length > 160) continue;
          const norm = normalizeKey(clean);
          if (!norm || norm.length < 3 || index.has(norm)) continue;
          index.set(norm, {
            lat: point.lat, lon: point.lon, label: clean,
            source: layer.provider || layer.label || layer.id, layerId: layer.id, readAt: layer.readAt || null,
          });
        }
      }
    }
    return {
      lookup(text) {
        const norm = normalizeKey(text);
        if (!norm) return null;
        if (index.has(norm)) return index.get(norm);
        if (norm.length >= 3) {
          for (const [key, value] of index) {
            if (key.length >= 3 && (key.includes(norm) || norm.includes(key))) return value;
          }
        }
        return null;
      },
      size: index.size,
      scanned,
      capped,
    };
  }

  /** Emprise déclarée [minLon, minLat, maxLon, maxLat] ; absente = monde. */
  function bboxHasPoint(bbox, lat, lon) {
    if (bbox == null) return true;
    if (!Array.isArray(bbox) || bbox.length < 4) return true;
    const [minLon, minLat, maxLon, maxLat] = bbox.map(Number);
    if (![minLon, minLat, maxLon, maxLat].every(Number.isFinite)) return true;
    return lon >= minLon && lon <= maxLon && lat >= minLat && lat <= maxLat;
  }

  /** Compare les types de clés déclarés par une couche à ceux du pivot.
   * Une couche sans clé, ou qui déclare une géométrie, reste joignable par
   * son emprise et sa géométrie ; une couche à clés seules exige un type
   * commun avec le pivot. */
  function declaredKeyStatus(decl, pivot) {
    const schema = decl?.schema || {};
    const keys = Array.isArray(schema.keys) ? schema.keys : [];
    const spatial = schema.spatial || null;
    if (!keys.length) return { ok: true, mode: spatial ? 'geometrie' : 'emprise', matched: [] };
    const matched = [];
    for (const raw of keys) {
      const layerKey = typeof raw === 'string' ? { type: raw } : raw;
      if (!layerKey) continue;
      const shaped = { ...layerKey, shape: layerKey.shape || shapeOf(layerKey.sample) };
      for (const pivotKey of pivot?.keys || []) {
        if (compatibleKey(shaped, { ...pivotKey, shape: pivotKey.shape || shapeOf(pivotKey.value) })) {
          matched.push(layerKey.type || layerKey.field || 'clé');
          break;
        }
      }
    }
    if (matched.length) return { ok: true, mode: 'cle', matched: [...new Set(matched)] };
    if (spatial) return { ok: true, mode: 'geometrie', matched: [] };
    return {
      ok: false,
      mode: 'cles-incompatibles',
      reason: `clés déclarées (${keys.map(k => (typeof k === 'string' ? k : k.type || k.field || 'clé')).join(', ')}) sans type commun avec le pivot`,
    };
  }

  /** Parcourt l'index déclaré : filtre sur l'emprise et les types de clés,
   * lit chaque couche retenue pour le point, sans énumérer aucun nom ici. */
  async function loadDeclaredLayers({ index, pivot, signal = null, timeoutMs = 15000 } = {}) {
    const entries = Array.isArray(index?.layers) ? index.layers : Array.isArray(index) ? index : [];
    const lat = Number(pivot?.lat), lon = Number(pivot?.lon);
    const selected = [];
    const decisions = [];
    for (const decl of entries) {
      if (!decl || !decl.id) continue;
      const label = decl.label || decl.id;
      if (!bboxHasPoint(decl.bbox, lat, lon)) {
        decisions.push({ id: decl.id, label, status: 'hors-emprise', reason: 'emprise déclarée ne contient pas le point' });
        continue;
      }
      const keyStatus = declaredKeyStatus(decl, pivot);
      if (!keyStatus.ok) {
        decisions.push({ id: decl.id, label, status: keyStatus.mode, reason: keyStatus.reason });
        continue;
      }
      selected.push({ decl, keyStatus });
    }
    const settled = await Promise.all(selected.map(async ({ decl, keyStatus }) => {
      const label = decl.label || decl.id;
      if (typeof decl.read !== 'function') {
        return {
          decision: { id: decl.id, label, status: 'sans-lecteur', reason: 'aucun lecteur déclaré pour ce point' },
          failure: {
            id: decl.id, label, provider: decl.provider || null, license: decl.license || null,
            sourceUrl: decl.sourceUrl || null, readAt: nowIso(), records: [], declaredIndex: true,
            schema: schemaFor([], { schema: decl.schema || {} }), declaration: { matchedBy: keyStatus.mode },
            loadError: 'aucun lecteur déclaré pour ce point',
          },
        };
      }
      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
      const onAbort = () => controller.abort();
      if (signal) {
        if (signal.aborted) controller.abort();
        else signal.addEventListener('abort', onAbort, { once: true });
      }
      try {
        const answer = await decl.read({ lat, lon, pivot, signal: controller.signal });
        const records = Array.isArray(answer?.records) ? answer.records : Array.isArray(answer) ? answer : [];
        const readAt = answer?.readAt || nowIso();
        const layer = {
          id: decl.id,
          label,
          provider: answer?.provider || decl.provider || null,
          license: answer?.license || decl.license || null,
          sourceUrl: answer?.sourceUrl || decl.sourceUrl || null,
          readAt,
          records,
          desc: { label, source: answer?.provider || decl.provider || null, license: answer?.license || decl.license || null, sourceUrl: answer?.sourceUrl || decl.sourceUrl || null },
          declaredIndex: true,
          declaration: {
            matchedBy: keyStatus.mode,
            matchedTypes: keyStatus.matched || [],
            bbox: decl.bbox ?? null,
            selected: records.length,
            note: answer?.note || null,
          },
          schema: schemaFor(records, { schema: decl.schema || {}, desc: { label, provider: decl.provider || null, sourceUrl: decl.sourceUrl || null, readAt } }),
        };
        return {
          layer,
          decision: { id: decl.id, label, status: 'lue', mode: keyStatus.mode, matchedTypes: keyStatus.matched || [], count: records.length },
        };
      } catch (error) {
        const message = timedOut ? `délai dépassé (${Math.round(timeoutMs / 1000)} s)` : String(error?.message || error).slice(0, 180);
        return {
          decision: { id: decl.id, label, status: 'indisponible', mode: keyStatus.mode, reason: message },
          failure: {
            id: decl.id, label, provider: decl.provider || null, license: decl.license || null,
            sourceUrl: decl.sourceUrl || null, readAt: nowIso(), records: [], declaredIndex: true,
            schema: schemaFor([], { schema: decl.schema || {} }),
            declaration: { matchedBy: keyStatus.mode, matchedTypes: keyStatus.matched || [], bbox: decl.bbox ?? null },
            loadError: message,
          },
        };
      } finally {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onAbort);
      }
    }));
    const layers = [];
    for (const item of settled) {
      if (item.layer) layers.push(item.layer);
      if (item.failure) layers.push(item.failure);
      if (item.decision) decisions.push(item.decision);
    }
    return { layers, decisions };
  }

  async function summarize({ pivot, layers = [], unloaded = null, live = true, signal = null }) {
    const prepared = layers.map(layer => ({
      ...layer,
      schema: layer.schema || schemaFor(layer.records, layer),
    }));
    const cross = buildCrossIndex(prepared);
    const layerResults = [];
    const timeline = [];
    const seenTimeline = new Set();

    for (const layer of prepared) {
      if (signal?.aborted) break;
      const schema = layer.schema;
      const result = {
        id: layer.id,
        label: layer.label || layer.id,
        provider: layer.provider || layer.desc?.source || layer.desc?.provider || layer.label || layer.id || null,
        license: layer.license || layer.desc?.license || null,
        sourceUrl: layer.sourceUrl || layer.desc?.sourceUrl || null,
        readAt: layer.readAt || layer.desc?.readAt || null,
        schema: {
          fields: schema.fields.length,
          inspected: schema.inspected,
          total: schema.total,
          complete: schema.complete,
          keys: schema.keys.map(k => ({ field: k.field, type: k.type || k.shape || 'clé', declared: k.declared })),
          spatial: schema.spatial ? (schema.spatial.kind === 'point' ? `point (${schema.spatial.latField}, ${schema.spatial.lonField})` : schema.spatial.kind) : null,
          proximityM: Math.round(schema.proximityM),
          textFields: schema.textFields.map(f => f.field),
        },
        status: 'empty',
        reason: null,
        matched: 0,
        shown: 0,
        matches: [],
        attempts: [],
        notes: [],
      };
      if (layer.declaration) {
        const mode = layer.declaration.matchedBy === 'cle'
          ? 'clé déclarée compatible' + (layer.declaration.matchedTypes?.length ? ' (' + layer.declaration.matchedTypes.join(', ') + ')' : '')
          : 'emprise déclarée + géométrie contenant le point';
        result.notes.push(`index déclaré : ${mode}`);
      }
      if (layer.loadError) {
        result.status = 'unavailable';
        result.reason = `lecture impossible : ${layer.loadError}`;
        result.notes.push('couche déclarée dans l’index mais non lue pour ce point ; aucune association inventée');
        layerResults.push(result);
        continue;
      }
      if (!schema.joinable) {
        result.status = 'unjoinable';
        result.reason = `non joignable : ${schema.unjoinableReason}`;
        layerResults.push(result);
        continue;
      }
      const records = layer.records || [];
      const matches = [];
      const attempts = [];
      let textTried = 0;
      let textCandidates = records.length;
      const small = records.length <= TEXT_ROWS_SMALL;
      const pivotTerms = new Set();
      for (const key of pivot?.keys || []) {
        const value = String(key.value || '').trim();
        if (value.length >= 3) pivotTerms.add(normalizeKey(value));
        if (key.label) {
          for (const token of String(key.label).match(/[A-Za-zÀ-ÿ0-9]{3,}/g) || []) pivotTerms.add(normalizeKey(token));
        }
      }
      let filteredCount = 0;
      for (let i = 0; i < records.length; i += 1) {
        const record = records[i];
        let match = joinRecord(record, schema, pivot);
        if (!match) {
          const hasOwnSpatial = Boolean(recordPoint(record, schema) || (schema.spatial?.kind === 'shape' && shapeRings(record)));
          if (!hasOwnSpatial) {
            let eligible = small;
            if (!eligible) {
              // Grande couche sans coordonnées : on limite la résolution texte
              // aux lignes dont le texte recoupe un nom ou code du pivot.
              const baseText = labelForRecord(record, schema);
              const normBase = normalizeKey(baseText);
              eligible = [...pivotTerms].some(term => term && term.length >= 3 && (normBase.includes(term) || term.includes(normBase))) &&
                filteredCount < TEXT_ROWS_FILTERED;
              if (eligible) filteredCount += 1;
            }
            if (eligible) {
              textTried += 1;
              const resolved = await associateTextRecord(record, schema, pivot, {
                signal,
                crossLookup: text => cross.lookup(text),
              });
              match = resolved.match;
              if (match) match.attempts = resolved.attempts;
              if (resolved.attempts?.length && (!match || match.mode === 'ia')) {
                attempts.push(...resolved.attempts.filter(a => a.status !== 'ok').slice(0, 6));
              }
            }
          }
        }
        if (match) {
          matches.push({ record, match });
        }
      }
      if (!small && records.length > 0) {
        result.notes.push(`résolution de texte tentée sur ${textTried} ligne(s) candidate(s) sur ${records.length} (sélection par recoupement nom/code du pivot, plafond déclaré ${TEXT_ROWS_FILTERED})`);
      }
      result.matched = matches.length;
      matches.sort((a, b) => (b.match.confidence || 0) - (a.match.confidence || 0));
      const shown = matches.slice(0, MATCH_DISPLAY);
      result.shown = shown.length;
      result.matches = shown.map(({ record, match }) => {
        const dates = extractDates(record, schema);
        for (const date of dates) {
          const key = date.date + '|' + date.label + '|' + (layer.id || '');
          if (seenTimeline.has(key)) continue;
          seenTimeline.add(key);
          timeline.push({
            date: date.date,
            year: date.year,
            label: date.label,
            layerId: layer.id,
            layerLabel: layer.label || layer.id,
            source: layer.provider || layer.desc?.source || layer.label || layer.id,
            readAt: layer.readAt || layer.desc?.readAt || null,
            mode: match.mode,
            confidence: match.confidence,
          });
        }
        return {
          label: labelForRecord(record, schema),
          mode: match.mode,
          op: match.op,
          confidence: match.confidence,
          detail: match.detail,
          field: match.field || null,
          url: match.url || null,
          distanceM: match.distanceM ?? null,
          aiModel: match.aiModel || null,
          aiReadAt: match.aiReadAt || null,
          dates: dates.map(d => d.date),
          fields: recordPayload(record, schema),
        };
      });
      if (matches.length > shown.length) {
        result.notes.push(`${matches.length} enregistrements associés, les ${shown.length} plus confiants sont affichés`);
      }
      if (attempts.length) result.attempts = attempts.slice(0, 8);
      if (matches.length) {
        result.status = 'joined';
      } else {
        result.status = 'empty';
        const keyList = schema.keys.length ? schema.keys.map(k => k.field + ' (' + (k.type || k.shape) + ')').join(', ') : 'aucune clé';
        result.reason = `aucun enregistrement associé (hors couverture ou aucune correspondance ; clés lues : ${keyList}${schema.spatial ? ' ; géométrie ' + schema.spatial.kind : ''})`;
      }
      if (cross.capped) result.notes.push(`index de croisement de noms limité aux ${CROSS_INDEX_LIMIT} premiers enregistrements chargés`);
      result.textTried = textTried;
      layerResults.push(result);
    }

    // Flux live : chaque fournisseur est interrogé pour le point ; un flux
    // indisponible ou hors emprise reste affiché sur sa ligne.
    const liveResults = [];
    if (live) {
      for (const provider of fluxProviders) {
        const readAt = nowIso();
        try {
          const answer = await provider.fetch({ lat: Number(pivot.lat), lon: Number(pivot.lon), pivot, signal });
          const status = answer?.status || (answer?.items?.length ? 'ok' : 'empty');
          liveResults.push({
            id: provider.id,
            label: provider.label || provider.id,
            status,
            readAt: answer?.readAt || readAt,
            sourceUrl: answer?.sourceUrl || null,
            summary: answer?.summary || null,
            reason: answer?.reason || null,
            coverage: answer?.coverage || null,
            items: answer?.items || [],
          });
        } catch (error) {
          liveResults.push({
            id: provider.id,
            label: provider.label || provider.id,
            status: 'unavailable',
            readAt,
            sourceUrl: provider.sourceUrl || null,
            summary: null,
            reason: String(error?.message || error).slice(0, 200),
            coverage: null,
            items: [],
          });
        }
      }
    }

    timeline.sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.label).localeCompare(String(b.label)));
    const joined = layerResults.filter(l => l.status === 'joined').length;
    const empty = layerResults.filter(l => l.status === 'empty').length;
    const unjoinable = layerResults.filter(l => l.status === 'unjoinable').length;
    const unavailable = layerResults.filter(l => l.status === 'unavailable').length;
    const loaded = layerResults.length - unavailable;
    return {
      pivot,
      readAt: nowIso(),
      layers: layerResults,
      counts: { loaded, declared: layerResults.length, joined, empty, unjoinable, unavailable },
      unloaded: unloaded || null,
      crossIndex: { size: cross.size, scanned: cross.scanned, capped: cross.capped },
      live: liveResults,
      timeline,
      notes: [
        `schéma lu dans les données : ${loaded} couche(s) lue(s) sur ${layerResults.length} déclarée(s), ${joined} avec des associations, ${empty} sans association, ${unjoinable} non joignable(s), ${unavailable} indisponible(s)`,
        ...(unloaded?.count ? [`${unloaded.count} couche(s) du catalogue non chargée(s) : non jointes (activez-les dans Couches pour les inclure)`] : []),
      ],
    };
  }

  /* ---------- pivot et résolution de requête ---------- */

  function mergePivotKeys(keys) {
    const out = [];
    const seen = new Map();
    for (const key of keys) {
      if (!key || key.value == null || String(key.value).trim() === '') continue;
      const value = String(key.value).trim();
      const norm = normalizeKey(value);
      if (!norm) continue;
      const type = key.type || 'value';
      const id = normType(type) + ':' + norm;
      if (seen.has(id)) continue;
      const entry = {
        type,
        value,
        label: key.label || value,
        norm,
        shape: shapeOf(value),
        service: key.service || null,
        readAt: key.readAt || null,
        sourceUrl: key.sourceUrl || null,
      };
      seen.set(id, entry);
      out.push(entry);
    }
    return out;
  }

  async function resolvePivot(lat, lon, options = {}) {
    const started = nowIso();
    const keys = [];
    const extents = [];
    const services = [];
    for (const service of pivotServices) {
      try {
        const answer = await service.reverse({ lat: Number(lat), lon: Number(lon), signal: options.signal });
        const status = answer?.status || (answer?.keys?.length ? 'ok' : 'empty');
        services.push({
          id: service.id,
          label: service.label || service.id,
          status,
          readAt: answer?.readAt || nowIso(),
          sourceUrl: answer?.sourceUrl || service.sourceUrl || null,
          reason: answer?.reason || null,
          count: answer?.keys?.length || 0,
        });
        for (const key of answer?.keys || []) keys.push({ ...key, service: key.service || service.label || service.id, sourceUrl: key.sourceUrl || answer?.sourceUrl || service.sourceUrl || null });
        for (const extent of answer?.extents || []) extents.push({ ...extent, service: service.label || service.id });
      } catch (error) {
        services.push({
          id: service.id,
          label: service.label || service.id,
          status: 'unavailable',
          readAt: nowIso(),
          sourceUrl: service.sourceUrl || null,
          reason: String(error?.message || error).slice(0, 200),
          count: 0,
        });
      }
    }
    const provided = Array.isArray(options.keys)
      ? options.keys.filter(key => key && key.value != null && String(key.value).trim() !== '')
      : [];
    if (provided.length) {
      const at = nowIso();
      const label = options.keysLabel || 'Données attachées au point';
      const sourceUrl = options.keysUrl || null;
      services.push({
        id: 'point-keys',
        label,
        status: 'ok',
        readAt: at,
        sourceUrl,
        reason: null,
        count: provided.length,
      });
      for (const key of provided) {
        keys.push({
          ...key,
          service: key.service || label,
          sourceUrl: key.sourceUrl || sourceUrl,
          readAt: key.readAt || at,
        });
      }
    }
    const merged = mergePivotKeys(keys);
    return {
      kind: 'point',
      lat: Number(lat),
      lon: Number(lon),
      readAt: started,
      keys: merged,
      extents,
      services,
    };
  }

  async function resolveQuery(text, options = {}) {
    const query = String(text || '').trim();
    const started = nowIso();
    const pivot = options.pivot || null;
    if (!query) return { query, readAt: started, candidates: [], steps: [], ai: null };
    const steps = [];
    const candidates = [];
    const sourcesLues = [];
    const parsed = parseAddress(query);
    const addCandidate = (candidate, step) => {
      if (!Number.isFinite(Number(candidate?.lat)) || !Number.isFinite(Number(candidate?.lon))) return;
      const lat = Number(candidate.lat), lon = Number(candidate.lon);
      if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return;
      const distanceM = pivot && Number.isFinite(Number(pivot.lat))
        ? haversineM(Number(pivot.lat), Number(pivot.lon), lat, lon) : null;
      const shape = shapeOf(query);
      candidates.push({
        lat,
        lon,
        label: candidate.label || query,
        title: candidate.title || null,
        extract: candidate.extract || null,
        url: candidate.url || null,
        source: candidate.source || step.service || step.id || 'service',
        step: step.step,
        readAt: candidate.readAt || nowIso(),
        distanceM,
        keys: candidate.keys || [],
        confidence: candidate.confidence != null
          ? candidate.confidence
          : (step.step === 'geocodage' ? 0.8 : step.step === 'recherche-web' ? 0.7 : step.step === 'croisement' ? 0.6 : 0.5),
        queryShape: shape,
      });
    };

    for (const geocoder of geocoders) {
      try {
        const at = nowIso();
        const answer = await geocoder.search(query, { pivot, signal: options.signal });
        const results = Array.isArray(answer?.results) ? answer.results : Array.isArray(answer) ? answer : [];
        steps.push({
          step: 'geocodage', id: geocoder.id, service: geocoder.label || geocoder.id,
          status: results.length ? 'ok' : (answer?.status || 'vide'),
          url: answer?.url || geocoder.url || null, count: results.length, at, reason: answer?.reason || null,
        });
        for (const result of results) addCandidate(result, { step: 'geocodage', service: geocoder.label || geocoder.id, id: geocoder.id });
      } catch (error) {
        steps.push({
          step: 'geocodage', id: geocoder.id, service: geocoder.label || geocoder.id,
          status: 'indisponible', url: geocoder.url || null, count: 0, at: nowIso(),
          reason: String(error?.message || error).slice(0, 160),
        });
      }
    }

    for (const web of webNameSearches) {
      try {
        const at = nowIso();
        const answer = await web.search(query, { pivot, signal: options.signal });
        const results = Array.isArray(answer?.results) ? answer.results : [];
        steps.push({
          step: 'recherche-web', id: web.id, service: web.label || web.id,
          status: results.length ? 'ok' : (answer?.status || 'vide'),
          url: answer?.url || web.url || null, count: results.length, at, reason: answer?.reason || null,
        });
        for (const src of answer?.sources || []) {
          if (src && (src.url || src.title)) sourcesLues.push({ ...src, source: web.label || web.id });
        }
        for (const result of results) {
          if (result?.url) sourcesLues.push({ title: result.title || result.label || null, url: result.url, source: web.label || web.id });
          addCandidate(result, { step: 'recherche-web', service: web.label || web.id, id: web.id });
        }
      } catch (error) {
        steps.push({
          step: 'recherche-web', id: web.id, service: web.label || web.id,
          status: 'indisponible', url: web.url || null, count: 0, at: nowIso(),
          reason: String(error?.message || error).slice(0, 160),
        });
      }
    }

    // Croisement avec les couches déjà chargées.
    const cross = options.crossLookup || null;
    if (cross) {
      const hit = cross(query);
      if (hit) {
        steps.push({ step: 'croisement', id: 'couches-chargees', service: 'couches déjà chargées', status: 'ok', count: 1, at: nowIso(), url: null, reason: null });
        addCandidate({ ...hit, label: hit.label || query, source: hit.source || 'couche chargée' }, { step: 'croisement', service: 'couches déjà chargées', id: 'couches-chargees' });
      } else {
        steps.push({ step: 'croisement', id: 'couches-chargees', service: 'couches déjà chargées', status: 'vide', count: 0, at: nowIso(), url: null, reason: null });
      }
    }

    // IA : toujours interrogée pour dire si elle est disponible ; sa
    // proposition est affichée à côté des chemins déterministes, sans les
    // remplacer. Un désaccord géographique est écrit, jamais arbitré en silence.
    let aiAnswer = null;
    for (const ai of aiServices) {
      try {
        const at = nowIso();
        const deterministicBeforeAi = candidates.slice();
        const answer = await ai.resolve(query, {
          pivot,
          candidates: candidates.slice(0, 8).map(c => ({
            label: c.label, lat: c.lat, lon: c.lon, source: c.source,
            url: c.url || null, confidence: c.confidence, step: c.step,
          })),
          sourcesLues: sourcesLues.slice(0, 8),
          parsed, signal: options.signal,
        });
        aiAnswer = {
          service: ai.label || ai.id,
          available: Boolean(answer?.available),
          reason: answer?.reason || null,
          model: answer?.model || null,
          provider: answer?.provider || null,
          providerLabel: answer?.providerLabel || null,
          mode: answer?.mode || null,
          state: answer?.state || null,
          extraction: answer?.extraction || null,
          analysis: answer?.analysis || null,
          readAt: answer?.readAt || at,
          sourceUrl: answer?.sourceUrl || null,
          proposals: answer?.proposals || [],
          disagreements: [],
          url: answer?.endpoint || null,
        };
        const hasAiContent = aiAnswer.proposals.length || aiAnswer.analysis;
        steps.push({
          step: 'ia', id: ai.id, service: ai.label || ai.id,
          status: aiAnswer.available ? (hasAiContent ? 'ok' : 'vide') : 'indisponible',
          url: aiAnswer.url || null, count: hasAiContent ? Math.max(1, aiAnswer.proposals.length) : 0, at, reason: aiAnswer.reason,
        });
        if (!aiAnswer.available) break;
        const disagreements = [];
        for (const proposal of aiAnswer.proposals) {
          if (!Number.isFinite(Number(proposal?.lat)) || !Number.isFinite(Number(proposal?.lon))) continue;
          const raw = Number(proposal.confidence);
          const confidence = Math.round(Math.min(0.78, Number.isFinite(raw) ? (raw > 1 ? raw / 100 : raw) : 0.5) * 100) / 100;
          addCandidate({
            lat: Number(proposal.lat), lon: Number(proposal.lon),
            label: proposal.name || proposal.label || query,
            url: proposal.sourceUrl || aiAnswer.sourceUrl || null,
            extract: proposal.justification || null,
            source: `analyse IA (${aiAnswer.model || 'modèle'})`,
            confidence,
            readAt: aiAnswer.readAt,
            keys: proposal.keys || [],
          }, { step: 'ia', service: `analyse IA (${aiAnswer.model || 'modèle'})`, id: ai.id });
          let nearest = null;
          for (const det of deterministicBeforeAi) {
            if (!Number.isFinite(Number(det?.lat)) || !Number.isFinite(Number(det?.lon))) continue;
            const distanceM = haversineM(Number(det.lat), Number(det.lon), Number(proposal.lat), Number(proposal.lon));
            if (!nearest || distanceM < nearest.distanceM) nearest = { candidate: det, distanceM };
          }
          if (nearest && nearest.distanceM > AI_DISAGREEMENT_RADIUS_M) {
            disagreements.push({
              distanceM: Math.round(nearest.distanceM),
              ai: {
                name: proposal.name || proposal.label || query,
                lat: Number(proposal.lat), lon: Number(proposal.lon),
                confidence, justification: proposal.justification || null,
                sourceUrl: proposal.sourceUrl || aiAnswer.sourceUrl || null,
              },
              deterministic: {
                label: nearest.candidate.label, lat: nearest.candidate.lat, lon: nearest.candidate.lon,
                step: nearest.candidate.step, source: nearest.candidate.source,
                url: nearest.candidate.url || null, confidence: nearest.candidate.confidence,
              },
              reason: `l’IA propose « ${proposal.name || proposal.label || query} » à ${Math.round(nearest.distanceM / 1000)} km du chemin déterministe « ${nearest.candidate.label} » (${nearest.candidate.step} · ${nearest.candidate.source})`,
            });
          }
        }
        aiAnswer.disagreements = disagreements;
      } catch (error) {
        aiAnswer = {
          service: ai.label || ai.id,
          available: false,
          reason: String(error?.message || error).slice(0, 200),
          readAt: nowIso(),
          proposals: [],
          url: ai.endpoint || null,
        };
        steps.push({
          step: 'ia', id: ai.id, service: ai.label || ai.id, status: 'indisponible',
          url: ai.endpoint || null, count: 0, at: nowIso(), reason: aiAnswer.reason,
        });
        break;
      }
    }

    // Ordre : confiance, puis proximité du pivot pour départager.
    candidates.sort((a, b) => (b.confidence - a.confidence) ||
      ((a.distanceM ?? Infinity) - (b.distanceM ?? Infinity)));
    // Dédoublonnage par position arrondie à ~10 m.
    const unique = [];
    const seen = new Set();
    for (const candidate of candidates) {
      const id = candidate.lat.toFixed(4) + ',' + candidate.lon.toFixed(4);
      if (seen.has(id)) continue;
      seen.add(id);
      unique.push(candidate);
    }
    return {
      query,
      parsed,
      readAt: started,
      candidates: unique,
      steps: steps.slice(0, 30),
      ai: aiAnswer,
    };
  }

  function register(list, item) {
    if (!item || !item.id) return false;
    const index = list.findIndex(entry => entry.id === item.id);
    if (index >= 0) list[index] = item;
    else list.push(item);
    return true;
  }

  const api = {
    addPivotService: service => register(pivotServices, service),
    addGeocoder: geocoder => register(geocoders, geocoder),
    addNameWebSearch: search => register(webNameSearches, search),
    addFluxProvider: provider => register(fluxProviders, provider),
    addAiService: service => register(aiServices, service),
    normalizeKey,
    shapeOf,
    parseAddress,
    looksLikeAddress,
    inferSchema: (records, meta = {}) => inferSchema(records, meta),
    schemaFor: (records, meta = {}) => schemaFor(records, meta),
    shapeRings,
    pointInRings,
    joinRecord,
    extractDates,
    associateTextRecord,
    buildCrossIndex,
    loadDeclaredLayers,
    declaredKeyStatus,
    bboxHasPoint,
    summarize,
    resolvePivot,
    resolveQuery,
    keyMatchesPivot: keyAgainstPivot,
    constants: { DEFAULT_PROXIMITY_M, SCHEMA_SAMPLE, TEXT_ROWS_SMALL, TEXT_ROWS_FILTERED, MATCH_DISPLAY, CROSS_INDEX_LIMIT },
    counts: () => ({
      pivotServices: pivotServices.length,
      geocoders: geocoders.length,
      webNameSearches: webNameSearches.length,
      fluxProviders: fluxProviders.length,
      aiServices: aiServices.length,
    }),
  };

  root.ATLAS_PLACE_ENGINE = api;
  root.ATLAS_PLACE = api;
})(typeof window !== 'undefined' ? window : globalThis);
