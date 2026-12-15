/**
 * Construit les couches ATLAS des flux poussés testés par l'équipe 2.
 *
 * Source : les réponses brutes bornées de `docs/sources/_equipe2/snapshots/`
 * (mesurées le 15 décembre 2026). Sortie : un fichier JSON par couche logique
 * dans `public/atlas/connectors/`, plus `index.json`. Aucun autre dossier
 * n'est écrit : ni `public/data/`, ni `services/pipeline/`.
 *
 * Chaque couche porte ses points, ses tracés complets (segments ou anneaux
 * fermés), sa licence, son attribution et son relevé mesuré.
 *
 * Usage : node scripts/build-connector-layers.mjs
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SNAP = join(ROOT, 'docs/sources/_equipe2/snapshots');
const OUT = join(ROOT, 'public/atlas/connectors');
const MEASURED = join(ROOT, 'docs/sources/_equipe2/webhooks.json');
const META = join(ROOT, 'docs/sources/_equipe2/_meta.json');

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const finite = (v) => Number.isFinite(Number(v));
const round = (v, d = 4) => Math.round(v * 10 ** d) / 10 ** d;

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function iso(v) {
  if (v == null) return null;
  if (typeof v === 'number') {
    const d = new Date(v);
    return Number.isFinite(d.getTime()) ? d.toISOString() : null;
  }
  const d = new Date(v);
  return Number.isFinite(d.getTime()) ? d.toISOString() : String(v);
}

function pointProps(f) {
  return f?.properties || {};
}

/** Anneau fermé, sans doublon consécutif ni point final répété. */
function cleanRing(points) {
  const out = [];
  for (const p of points || []) {
    if (!Array.isArray(p) || p.length < 2) continue;
    const lon = round(p[0], 4);
    const lat = round(p[1], 4);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    const last = out[out.length - 1];
    if (last && last[0] === lon && last[1] === lat) continue;
    out.push([lon, lat]);
  }
  // Fermeture : le premier point n'est pas répété dans le stockage.
  if (out.length > 1) {
    const a = out[0];
    const b = out[out.length - 1];
    if (a[0] === b[0] && a[1] === b[1]) out.pop();
  }
  return out;
}

function ringArea(ring) {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

/** Centroïde surfacique ; à défaut (anneau dégénéré), centre de la boîte. */
function ringCentroid(ring) {
  if (!ring || ring.length < 3) return null;
  const area = ringArea(ring);
  if (Math.abs(area) > 1e-12) {
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < ring.length; i++) {
      const [x1, y1] = ring[i];
      const [x2, y2] = ring[(i + 1) % ring.length];
      const t = x1 * y2 - x2 * y1;
      cx += (x1 + x2) * t;
      cy += (y1 + y2) * t;
    }
    return { lon: round(cx / (6 * area), 4), lat: round(cy / (6 * area), 4) };
  }
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of ring) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  return { lon: round((minX + maxX) / 2, 4), lat: round((minY + maxY) / 2, 4) };
}

function polygonsOf(geometry) {
  const type = geometry?.type;
  const c = geometry?.coordinates;
  if (type === 'Polygon') return Array.isArray(c?.[0]) ? [c[0]] : [];
  if (type === 'MultiPolygon') return (c || []).map((poly) => poly?.[0]).filter(Array.isArray);
  return [];
}

/** Toutes les paires [lon,lat] d'une géométrie, même dans un anneau dégénéré. */
function allCoords(geometry) {
  const out = [];
  const walk = (node) => {
    if (!Array.isArray(node)) return;
    if (node.length >= 2 && finite(node[0]) && finite(node[1]) && !Array.isArray(node[0])) {
      out.push([Number(node[0]), Number(node[1])]);
      return;
    }
    for (const child of node) walk(child);
  };
  walk(geometry?.coordinates);
  return out;
}

function bboxCenter(points) {
  if (!points.length) return null;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of points) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  return { lon: round((minX + maxX) / 2, 4), lat: round((minY + maxY) / 2, 4) };
}

function lineStringsOf(geometry) {
  const type = geometry?.type;
  const c = geometry?.coordinates;
  if (type === 'LineString') return [c];
  if (type === 'MultiLineString') return c || [];
  return [];
}

/** Mesures réelles de l'endpoint, extraites de webhooks.json. */
function measurementFor(webhooks, predicate) {
  const rows = (webhooks.endpoints || []).filter(predicate);
  if (!rows.length) return null;
  const e = rows[0];
  return {
    testedAt: webhooks.testedAt,
    status: e.status,
    latencyMs: e.latencyMs,
    bytes: e.bytes,
    format: e.format,
    cors: e.cors,
    refresh: e.refresh,
    verdict: e.verdict,
    latest: e.latest ?? null,
  };
}

const webhooks = existsSync(MEASURED) ? readJson(MEASURED) : { endpoints: [] };
const meta = existsSync(META) ? readJson(META) : { snapshots: {} };
const snapMeta = (name) => meta.snapshots?.[name] || {};

mkdirSync(OUT, { recursive: true });

const layers = [];

/* ---------------- Séisme — USGS 2.5+ 24 h ---------------- */
{
  const raw = readJson(join(SNAP, 'seisme.json'));
  const points = [];
  for (const f of raw.features || []) {
    const c = f.geometry?.coordinates;
    if (!Array.isArray(c) || !finite(c[0]) || !finite(c[1])) continue;
    const p = pointProps(f);
    points.push({
      lat: round(c[1], 4),
      lon: round(c[0], 4),
      name: p.place || `M ${p.mag}`,
      mag: num(p.mag),
      depthKm: num(c[2]),
      time: iso(p.time),
      alert: p.alert || null,
      tsunami: num(p.tsunami),
      url: p.url || null,
    });
  }
  layers.push({
    id: 'seisme',
    label: 'Séismes planétaires · USGS 24 h',
    theme: 'Séisme',
    color: '#f2b268',
    geometry: 'points',
    closed: false,
    source: 'USGS Earthquake Hazards Program',
    endpoint: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson',
    transport: 'HTTPS GET, GeoJSON, CORS *',
    format: 'GeoJSON FeatureCollection',
    license: 'Domaine public (USGS)',
    attribution: 'USGS Earthquake Hazards Program',
    refreshSec: 300,
    live: { parser: 'usgs', endpoint: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson', cors: true },
    measured: measurementFor(webhooks, (e) => e.id === 'usgs-quakes-2.5day'),
    snapshot: { file: 'snapshots/seisme.json', at: snapMeta('seisme.json').fetchedAt || null, total: points.length },
    note: 'Un point par séisme (magnitude, lieu, profondeur, heure, alerte). Flux poussé par polling : USGS met à jour toutes les 5 min.',
    points,
    lines: [],
  });
}

/* ---------------- Inondation — GDACS FL 30 jours ---------------- */
{
  const raw = readJson(join(SNAP, 'inondation.json'));
  const points = [];
  for (const f of raw.features || []) {
    const c = f.geometry?.coordinates;
    if (!Array.isArray(c) || !finite(c[0]) || !finite(c[1])) continue;
    const p = pointProps(f);
    points.push({
      lat: round(c[1], 4),
      lon: round(c[0], 4),
      name: p.name || p.eventname || `Inondation ${p.eventid}`,
      alertlevel: p.alertlevel || null,
      country: p.country || null,
      from: iso(p.fromdate),
      to: iso(p.todate),
      current: String(p.iscurrent) === 'true',
      severity: p.severitydata?.severitytext || null,
      source: p.source || null,
      url: p.url?.report || null,
    });
  }
  layers.push({
    id: 'inondation',
    label: 'Inondations · GDACS 30 jours',
    theme: 'Inondation',
    color: '#5fb0e8',
    geometry: 'points',
    closed: false,
    source: 'GDACS (UN OCHA-UNOSAT, JRC-ECHO)',
    endpoint: 'https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=FL&alertlevel=green;orange;red&fromDate=2026-11-15&toDate=2026-12-15',
    transport: 'HTTPS GET, GeoJSON (sans CORS → instantané)',
    format: 'GeoJSON FeatureCollection',
    license: 'CC BY 4.0 (GDACS Terms of use)',
    attribution: 'GDACS / UN OCHA-UNOSAT & Commission européenne JRC-ECHO',
    refreshSec: 900,
    live: null,
    measured: measurementFor(webhooks, (e) => e.theme === 'inondation' && String(e.url || '').includes('eventlist=FL')),
    snapshot: { file: 'snapshots/inondation.json', at: snapMeta('inondation.json').fetchedAt || null, total: points.length },
    note: 'Points centroïdes publiés par GDACS pour 39 épisodes de crue sur 30 jours. GDACS n’envoie pas d’en-tête CORS : le site statique sert l’instantané mesuré.',
    points,
    lines: [],
  });
}

/* ---------------- Cyclone — GDACS TC + trace complète ---------------- */
{
  const raw = readJson(join(SNAP, 'cyclone.json'));
  const points = [];
  for (const f of raw.features || []) {
    const c = f.geometry?.coordinates;
    if (!Array.isArray(c) || !finite(c[0]) || !finite(c[1])) continue;
    const p = pointProps(f);
    points.push({
      lat: round(c[1], 4),
      lon: round(c[0], 4),
      name: p.eventname || p.name || `Cyclone ${p.eventid}`,
      alertlevel: p.alertlevel || null,
      current: String(p.iscurrent) === 'true',
      from: iso(p.fromdate),
      to: iso(p.todate),
      windKmh: num(p.severitydata?.severity),
      windText: p.severitydata?.severitytext || null,
      source: p.source || null,
      url: p.url?.report || null,
      geometryUrl: p.url?.geometry || null,
    });
  }
  const tracks = [];
  const trackMeta = [];
  for (const file of ['cyclone-1001353-geometry.json', 'cyclone-1001356-geometry.json']) {
    const full = join(SNAP, file);
    if (!existsSync(full)) continue;
    const geo = readJson(full);
    const segs = [];
    let name = null;
    let eventid = null;
    let cones = 0;
    for (const f of geo.features || []) {
      const cls = String(f.properties?.Class || '');
      name = name || f.properties?.eventname || null;
      eventid = eventid || f.properties?.eventid || null;
      if (/^Line_Line_/.test(cls)) {
        const idx = Number(cls.split('_').pop());
        for (const ls of lineStringsOf(f.geometry)) {
          const pts = cleanRing(ls);
          if (pts.length >= 2) segs.push({ idx: Number.isFinite(idx) ? idx : segs.length, pts });
        }
      } else if (/^Poly_Cones$/.test(cls)) {
        cones += 1;
      }
    }
    segs.sort((a, b) => a.idx - b.idx);
    // Chaînage des segments contigus uniquement : une coupure de trace (segment
    // disjoint) ouvre une nouvelle polyligne au lieu d'inventer un trait.
    // Chaque segment publié par GDACS est dessiné en entier, sommet par sommet.
    const chains = [];
    let chain = [];
    const TOUCH = 0.05;
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    for (const seg of segs) {
      let pts = seg.pts.slice();
      if (!chain.length) { chain = pts; continue; }
      const last = chain[chain.length - 1];
      const first = chain[0];
      const options = [
        { d: dist(last, pts[0]), at: 'last', rev: false },
        { d: dist(last, pts[pts.length - 1]), at: 'last', rev: true },
        { d: dist(first, pts[pts.length - 1]), at: 'first', rev: false },
        { d: dist(first, pts[0]), at: 'first', rev: true },
      ].sort((a, b) => a.d - b.d);
      const best = options[0];
      if (best.d > TOUCH) {
        chains.push(chain);
        chain = pts;
        continue;
      }
      if (best.rev) pts = pts.slice().reverse();
      if (best.at === 'last') {
        if (best.d < 1e-8) pts = pts.slice(1);
        chain.push(...pts);
      } else {
        if (best.d < 1e-8) pts = pts.slice(0, -1);
        chain = [...pts, ...chain];
      }
    }
    if (chain.length >= 2) chains.push(chain);
    for (const c of chains) tracks.push(c);
    trackMeta.push({
      file,
      eventid,
      name,
      segments: segs.length,
      polylines: chains.length,
      vertices: chains.reduce((n, c) => n + c.length, 0),
      conePolygons: cones,
      fetchedAt: snapMeta(file).fetchedAt || null,
    });
  }
  layers.push({
    id: 'cyclone',
    label: 'Cyclones · GDACS + trace complète',
    theme: 'Cyclone',
    color: '#e8665f',
    geometry: 'lines',
    closed: false,
    source: 'GDACS (UN OCHA-UNOSAT, JRC-ECHO)',
    endpoint: 'https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=TC&alertlevel=green;orange;red&fromDate=2026-11-15&toDate=2026-12-15',
    transport: 'HTTPS GET, GeoJSON + géométries (sans CORS → instantané)',
    format: 'GeoJSON FeatureCollection + LineString',
    license: 'CC BY 4.0 (GDACS ; source JTWC pour les TC)',
    attribution: 'GDACS / UN OCHA-UNOSAT & JRC-ECHO (source JTWC)',
    refreshSec: 900,
    live: null,
    measured: measurementFor(webhooks, (e) => e.theme === 'cyclone' && String(e.url || '').includes('eventlist=TC')),
    snapshot: {
      file: 'snapshots/cyclone.json + snapshots/cyclone-*-geometry.json',
      at: snapMeta('cyclone.json').fetchedAt || null,
      total: points.length,
      lines: tracks.length,
      tracks: trackMeta,
    },
    note: 'Un point par épisode cyclonique et des polylignes complètes pour chaque tempête : les segments Line_Line_* sont chaînés tant qu’ils se touchent et chaque sommet est conservé ; une coupure de trace ouvre une nouvelle polyligne (aucun trait inventé). Les cônes et polygones de vent restent dans la source.',
    points,
    lines: tracks,
  });
}

/* ---------------- Incendie — WFIGS périmètres courants ---------------- */
{
  const raw = readJson(join(SNAP, 'incendie.json'));
  const points = [];
  const lines = [];
  let rings = 0;
  for (const f of raw.features || []) {
    const p = pointProps(f);
    const ringsRaw = polygonsOf(f.geometry).map(cleanRing).filter((r) => r.length >= 3);
    // Anneau principal : le plus grand en surface pour le point dérivé.
    const biggest = ringsRaw.slice().sort((a, b) => Math.abs(ringArea(b)) - Math.abs(ringArea(a)))[0];
    // Point dérivé : centroïde de l'anneau principal, ou centre de boîte des
    // coordonnées publiées quand tous les anneaux sont dégénérés (2 incendies
    // WFIGS du relevé) : aucune donnée localisable n'est laissée de côté.
    const centroid = (biggest ? ringCentroid(biggest) : null) || bboxCenter(allCoords(f.geometry));
    const lat = centroid?.lat;
    const lon = centroid?.lon;
    if (finite(lat) && finite(lon)) {
      points.push({
        lat: round(lat, 4),
        lon: round(lon, 4),
        name: p.poly_IncidentName || `Incendie ${p.OBJECTID ?? ''}`.trim(),
        acres: num(p.attr_IncidentSize ?? p.poly_GISAcres),
        status: p.poly_FeatureStatus || null,
        category: p.poly_FeatureCategory || null,
        updated: iso(p.poly_DateCurrent ?? p.poly_PolygonDateTime),
      });
    }
    // Tous les anneaux extérieurs, fermés au tracé (closed:true), sans doublon.
    for (const ring of ringsRaw) {
      lines.push(ring);
      rings += 1;
    }
  }
  layers.push({
    id: 'incendie',
    label: 'Incendies · périmètres WFIGS (NIFC)',
    theme: 'Incendie',
    color: '#ff8a4c',
    geometry: 'polygons',
    closed: true,
    source: 'NIFC / WFIGS Interagency Fire Perimeters',
    endpoint: 'https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/WFIGS_Interagency_Perimeters_Current/FeatureServer/0/query?where=1%3D1&outFields=*&outSR=4326&maxAllowableOffset=0.02&f=geojson&resultRecordCount=100',
    transport: 'HTTPS GET, GeoJSON ArcGIS, CORS *',
    format: 'GeoJSON FeatureCollection (Polygon / MultiPolygon)',
    license: 'Domaine public US (Open Government Data Act 2019) / WFIGS Public Data',
    attribution: 'NIFC / WFIGS Interagency Fire Perimeters',
    refreshSec: 300,
    live: { parser: 'wfigs', endpoint: 'https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/WFIGS_Interagency_Perimeters_Current/FeatureServer/0/query?where=1%3D1&outFields=*&outSR=4326&maxAllowableOffset=0.02&f=geojson&resultRecordCount=100', cors: true },
    measured: measurementFor(webhooks, (e) => e.id === 'wfigs-perimeters-geojson' || (e.theme === 'incendie' && String(e.url || '').includes('f=geojson'))),
    snapshot: { file: 'snapshots/incendie.json', at: snapMeta('incendie.json').fetchedAt || null, total: points.length, rings },
    note: 'Chaque périmètre est tracé en anneaux fermés complets ; son point dérivé est le centroïde de l’anneau principal, ou le centre de boîte des coordonnées publiées quand l’anneau est dégénéré (2 feux du relevé) : les 32 incendies de l’instantané sont posés. WFIGS exige outFields=* et se simplifie avec maxAllowableOffset=0.02.',
    points,
    lines,
  });
}

/* ---------------- Trafic maritime — Digitraffic AIS ---------------- */
{
  const raw = readJson(join(SNAP, 'maritime.json'));
  const points = [];
  for (const f of raw.features || []) {
    const c = f.geometry?.coordinates;
    if (!Array.isArray(c) || !finite(c[0]) || !finite(c[1])) continue;
    const p = pointProps(f);
    points.push({
      lat: round(c[1], 4),
      lon: round(c[0], 4),
      name: `Navire ${p.mmsi ?? f.mmsi ?? ''}`.trim(),
      mmsi: num(p.mmsi ?? f.mmsi),
      sogKnots: num(p.sog),
      cogDeg: num(p.cog),
      navStat: num(p.navStat),
      heading: num(p.heading),
      time: iso(p.timestampExternal),
    });
  }
  layers.push({
    id: 'maritime',
    label: 'Trafic maritime · Digitraffic AIS (Finlande)',
    theme: 'Trafic maritime',
    color: '#5fd0ab',
    geometry: 'points',
    closed: false,
    source: 'Digitraffic / Fintraffic (Finlande)',
    endpoint: 'https://meri.digitraffic.fi/api/ais/v1/locations',
    transport: 'HTTPS GET, GeoJSON, CORS * ; MQTT over WSS séparé',
    format: 'GeoJSON FeatureCollection',
    license: 'CC BY 4.0',
    attribution: 'Digitraffic / Fintraffic (Finlande)',
    refreshSec: 120,
    live: { parser: 'ais', endpoint: 'https://meri.digitraffic.fi/api/ais/v1/locations', cors: true },
    measured: measurementFor(webhooks, (e) => e.id === 'digitraffic-ais-rest' || (e.theme === 'maritime' && String(e.url || '').includes('/locations'))),
    snapshot: { file: 'snapshots/maritime.json', at: snapMeta('maritime.json').fetchedAt || null, total: points.length },
    note: 'Un point par navire (MMSI, vitesse fond, route, cap, heure). AISStream (mondial) exige une clé et ferme le 31/12/2026 ; Digitraffic couvre les eaux finlandaises sans clé.',
    points,
    lines: [],
  });
}

/* ---------------- Alertes météo — NWS États-Unis ---------------- */
{
  const raw = readJson(join(SNAP, 'alertes-meteo.json'));
  const points = [];
  const lines = [];
  let located = 0;
  let withoutGeometry = 0;
  for (const f of raw.features || []) {
    const p = pointProps(f);
    const ringsRaw = polygonsOf(f.geometry).map(cleanRing).filter((r) => r.length >= 3);
    if (!ringsRaw.length) { withoutGeometry += 1; continue; }
    const biggest = ringsRaw.slice().sort((a, b) => Math.abs(ringArea(b)) - Math.abs(ringArea(a)))[0];
    const centroid = ringCentroid(biggest);
    if (finite(centroid?.lat) && finite(centroid?.lon)) {
      located += 1;
      points.push({
        lat: centroid.lat,
        lon: centroid.lon,
        name: `${p.event || 'Alerte'} · ${p.areaDesc || ''}`.trim(),
        severity: p.severity || null,
        urgency: p.urgency || null,
        certainty: p.certainty || null,
        areaDesc: p.areaDesc || null,
        sent: iso(p.sent),
        expires: iso(p.expires),
        headline: p.headline || null,
        url: p['@id'] || p.id || null,
      });
    }
    for (const ring of ringsRaw) lines.push(ring);
  }
  layers.push({
    id: 'alertes-meteo',
    label: 'Alertes météo · NWS (États-Unis)',
    theme: 'Alertes météo',
    color: '#efe483',
    geometry: 'polygons',
    closed: true,
    source: 'NOAA / National Weather Service',
    endpoint: 'https://api.weather.gov/alerts/active?severity=Severe,Extreme',
    transport: 'HTTPS GET, GeoJSON, CORS *',
    format: 'GeoJSON FeatureCollection (Polygon)',
    license: 'Domaine public US (NOAA / NWS)',
    attribution: 'NOAA / National Weather Service',
    refreshSec: 300,
    live: { parser: 'nws', endpoint: 'https://api.weather.gov/alerts/active?severity=Severe,Extreme', cors: true },
    measured: measurementFor(webhooks, (e) => e.id === 'nws-alerts-severe' || (e.theme === 'alertes-meteo' && /severity=/.test(String(e.url || '')))),
    snapshot: { file: 'snapshots/alertes-meteo.json', at: snapMeta('alertes-meteo.json').fetchedAt || null, total: (raw.features || []).length, located, withoutGeometry, rings: lines.length },
    note: `Un polygone fermé par alerte géolocalisée et son point dérivé (centroïde). ${withoutGeometry} alertes sans polygone (zones UGC sans table de centroïdes) ne sont pas posées sur la carte : elles ne sont pas localisables depuis la réponse seule.`,
    points,
    lines,
  });
}

for (const layer of layers) {
  writeFileSync(join(OUT, `${layer.id}.json`), JSON.stringify(layer) + '\n');
}

const index = {
  writtenAt: meta.testedAt || null,
  source: 'docs/sources/_equipe2 (mesures du 15 décembre 2026)',
  count: layers.length,
  layers: layers.map((l) => ({
    id: l.id,
    label: l.label,
    theme: l.theme,
    color: l.color,
    geometry: l.geometry,
    closed: l.closed,
    points: l.points.length,
    lines: l.lines.length,
    live: Boolean(l.live),
    endpoint: l.endpoint,
    license: l.license,
    attribution: l.attribution,
    measured: l.measured,
    snapshotAt: l.snapshot.at,
    note: l.note,
  })),
};
writeFileSync(join(OUT, 'index.json'), JSON.stringify(index, null, 2) + '\n');

console.log(
  `Couches : ${layers.length} · ` +
    layers
      .map((l) => `${l.id} ${l.points.length} pts/${l.lines.length} tracés`)
      .join(' · ')
);
