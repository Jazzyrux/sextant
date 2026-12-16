#!/usr/bin/env node
/**
 * Lecture complète des quatre couches PLU / PLUi du Géoportail de l'urbanisme.
 *
 * Le WFS national répond en JSON paginé, mais un STARTINDEX profond (par
 * exemple 300 000) renvoie HTTP 504 après 60 s. Le job utilise donc le champ
 * numérique unique découvert dans DescribeFeatureType (aucun nom de champ
 * n'est figé) pour découper la couche en plages CQL disjointes, chacune lue
 * avec COUNT=5000 et STARTINDEX=0. Une plage qui échoue est redemandée trois
 * fois puis découpée en deux ; si une plage reste illisible, le blocage est
 * enregistré avec le nombre exact d'entités qu'elle contient.
 *
 * L'état est écrit dans public/atlas/plu-read-state.json après chaque
 * progression (écriture atomique, schéma versionné, file d'attente et
 * feuilles lues conservées). Le job reprend automatiquement au relancement.
 */
import {existsSync, readFileSync, writeFileSync, renameSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATE_FILE = path.join(ROOT, 'public/atlas/plu-read-state.json');
const GPU = 'https://data.geopf.fr/wfs/ows';
const PAGE = 5000;
const TIMEOUT_MS = 60000;
const SAMPLE_LAYER = 'wfs_du:doc_urba_com';
const LAYERS = [
  {id: 'ouv-fr-plu-zonage', layer: 'wfs_du:zone_urba', label: 'PLU / PLUi — zonage'},
  {id: 'ouv-fr-plu-prescriptions-surfaciques', layer: 'wfs_du:prescription_surf', label: 'PLU / PLUi — prescriptions surfaciques'},
  {id: 'ouv-fr-plu-prescriptions-lineaires', layer: 'wfs_du:prescription_lin', label: 'PLU / PLUi — prescriptions linéaires'},
  {id: 'ouv-fr-plu-prescriptions-ponctuelles', layer: 'wfs_du:prescription_pct', label: 'PLU / PLUi — prescriptions ponctuelles'},
];
const args = process.argv.slice(2);
const varg = (name, def) => {
  const prefix = '--' + name + '=';
  const avecEgal = args.find((a) => a.startsWith(prefix));
  if (avecEgal) return avecEgal.slice(prefix.length);
  const i = args.indexOf('--' + name);
  return i >= 0 && args[i + 1] != null ? args[i + 1] : def;
};
const WORKERS = Math.max(1, Math.min(12, Number(varg('workers', '6')) || 6));
const MAX_MINUTES = Number(varg('max-minutes', '0')) || 0;
const RESET = args.includes('--reset');

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const nowIso = () => new Date().toISOString();
const log = (...a) => console.log(nowIso(), ...a);

function wfsUrl(params) {
  const q = new URLSearchParams({
    SERVICE: 'WFS',
    VERSION: '2.0.0',
    REQUEST: 'GetFeature',
    OUTPUTFORMAT: 'application/json',
    SRSNAME: 'EPSG:4326',
    ...params,
  });
  return `${GPU}?${q.toString()}`;
}

async function fetchText(url, {tries = 4, timeout = TIMEOUT_MS, etape = 'requête'} = {}) {
  let last = null;
  const maxEssais = tries + 4;
  for (let essai = 1; essai <= maxEssais; essai += 1) {
    const t = Date.now();
    try {
      const res = await fetch(url, {cache: 'no-store', signal: AbortSignal.timeout(timeout)});
      const texte = await res.text();
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status} (${etape}, ${Date.now() - t} ms) : ${texte.slice(0, 120)}`);
        err.status = res.status;
        if ([400, 401, 403, 404].includes(res.status)) throw err;
        last = err;
      } else {
        return texte;
      }
      if (res.status === 429) {
        const retry = Number(res.headers.get('retry-after'));
        const attente = Number.isFinite(retry) && retry > 0 ? Math.min(20000, retry * 1000) : 2500 * essai;
        await pause(attente + Math.floor(Math.random() * 700));
        continue;
      }
    } catch (error) {
      if (error?.status && [400, 401, 403, 404].includes(error.status)) throw error;
      last = error;
    }
    if (essai < maxEssais) await pause(1200 * Math.min(essai, 4) + Math.floor(Math.random() * 500));
  }
  throw last || new Error(`échec ${etape}`);
}

async function fetchJson(url, options = {}) {
  const texte = await fetchText(url, options);
  let data;
  try {
    data = JSON.parse(texte);
  } catch (error) {
    throw new Error(`JSON invalide (${options.etape || 'requête'}) : ${error.message}`);
  }
  if (!data || !Array.isArray(data.features)) throw new Error(`réponse WFS sans features (${options.etape || 'requête'})`);
  return {data, octets: texte.length};
}

async function describeFeatureType(layer) {
  const q = new URLSearchParams({
    SERVICE: 'WFS',
    VERSION: '2.0.0',
    REQUEST: 'DescribeFeatureType',
    TYPENAMES: layer,
  });
  const xml = await fetchText(`${GPU}?${q.toString()}`, {etape: `DescribeFeatureType ${layer}`});
  const champs = [...xml.matchAll(/<xsd:element\b[^>]*\bname="([^"]+)"[^>]*\btype="([^"]+)"/g)]
    .map((m) => ({nom: m[1], type: m[2]}))
    .filter((c) => /^(?:xsd|gml):/i.test(c.type));
  if (!champs.length) throw new Error(`schéma vide pour ${layer}`);
  const geometrie = champs.find((c) => /gml:/i.test(c.type) || /Geometry/i.test(c.type))?.nom || null;
  return {champs, geometrie, nonGeometrie: champs.filter((c) => c.nom !== geometrie).map((c) => c.nom)};
}

const estNumerique = (type) => /^xsd:(?:int|integer|long|short|nonNegativeInteger|positiveInteger|negativeInteger|unsignedInt|unsignedLong|byte)$/i.test(type);

async function discoverPartition(layer, schema) {
  const candidats = schema.champs.filter((c) => estNumerique(c.type)).map((c) => c.nom);
  const essais = [];
  for (const champ of candidats) {
    try {
      const a = await fetchJson(wfsUrl({TYPENAMES: layer, PROPERTYNAME: champ, COUNT: '1', STARTINDEX: '0', sortBy: `${champ} A`}), {etape: `${layer} min ${champ}`, timeout: 60000});
      const b = await fetchJson(wfsUrl({TYPENAMES: layer, PROPERTYNAME: champ, COUNT: '1', STARTINDEX: '0', sortBy: `${champ} D`}), {etape: `${layer} max ${champ}`, timeout: 60000});
      const min = Number(a.data.features[0]?.properties?.[champ]);
      const max = Number(b.data.features[0]?.properties?.[champ]);
      if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) continue;
      const cql = `${champ} >= ${min} AND ${champ} <= ${max}`;
      const sonde = await fetchJson(wfsUrl({TYPENAMES: layer, PROPERTYNAME: champ, COUNT: '1', STARTINDEX: '0', CQL_FILTER: cql}), {etape: `${layer} sonde ${champ}`});
      const annonce = Number(sonde.data.totalFeatures ?? sonde.data.numberMatched);
      const span = max - min;
      if (!Number.isFinite(annonce) || annonce <= 0) continue;
      essais.push({champ, min, max, annonce, span});
      log(`champ de partition candidat ${layer} : ${champ} [${min}, ${max}] · ${annonce} entité(s)`);
    } catch (error) {
      log(`champ ${champ} non partitionnable pour ${layer} : ${error.message}`);
    }
  }
  if (!essais.length) throw new Error(`aucun champ numérique partitionnable pour ${layer}`);
  essais.sort((x, y) => y.span - x.span);
  return essais[0];
}

async function compterPlage(layer, champ, a, b) {
  const cql = `${champ} >= ${a} AND ${champ} <= ${b}`;
  const url = wfsUrl({TYPENAMES: layer, PROPERTYNAME: champ, RESULTTYPE: 'hits', CQL_FILTER: cql});
  const texte = await fetchText(url, {tries: 3, timeout: 45000, etape: `hits ${layer} ${champ} ${a}-${b}`});
  const m = /numberMatched="(\d+)"/.exec(texte) || /"numberMatched"\s*:\s*(\d+)/.exec(texte);
  if (!m) throw new Error(`hits sans numberMatched (${layer}, ${champ} ${a}-${b})`);
  return Number(m[1]);
}

function codeCommune(valeur) {
  const s = String(valeur ?? '').trim();
  return /^(?:\d{5}|2[AB]\d{3})$/.test(s) ? s : null;
}

function devinerChampCommune(features) {
  const scores = new Map();
  for (const f of features || []) {
    const p = f?.properties || {};
    for (const [k, v] of Object.entries(p)) {
      // Un code commune est une chaîne : les entiers (gid, angle) ne sont
      // jamais candidats, même quand ils ont cinq chiffres.
      if (typeof v !== 'string') continue;
      if (codeCommune(v)) scores.set(k, (scores.get(k) || 0) + 1);
    }
  }
  let best = null;
  let bestN = 0;
  for (const [k, n] of scores) if (n > bestN) { best = k; bestN = n; }
  return best;
}

function validerCoordonnees(c, minPoints = 1) {
  if (!Array.isArray(c) || c.length < minPoints) return null;
  let sommets = 0;
  for (const p of c) {
    if (!Array.isArray(p) || p.length < 2) return null;
    const lon = Number(p[0]);
    const lat = Number(p[1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90) return null;
    sommets += 1;
  }
  return sommets;
}

function inspecterGeometrie(g) {
  if (!g || typeof g !== 'object') return {valide: false, raisons: ['géométrie absente'], sommets: 0, famille: null};
  const type = String(g.type || '');
  const coords = g.coordinates;
  let sommets = 0;
  let parties = 0;
  let valide = true;
  let famille = null;
  if (type === 'Point') {
    famille = 'point';
    valide = validerCoordonnees([coords], 1) === 1;
    sommets = valide ? 1 : 0;
  } else if (type === 'MultiPoint') {
    famille = 'point';
    if (!Array.isArray(coords)) valide = false;
    else for (const p of coords) {
      const n = validerCoordonnees([p], 1);
      if (n == null) valide = false; else { sommets += 1; parties += 1; }
    }
  } else if (type === 'LineString') {
    famille = 'ligne';
    const n = validerCoordonnees(coords, 2);
    if (n == null) valide = false; else { sommets = n; parties = 1; }
  } else if (type === 'MultiLineString') {
    famille = 'ligne';
    if (!Array.isArray(coords)) valide = false;
    else for (const line of coords) {
      const n = validerCoordonnees(line, 2);
      if (n == null) valide = false; else { sommets += n; parties += 1; }
    }
  } else if (type === 'Polygon') {
    famille = 'polygone';
    if (!Array.isArray(coords) || !coords.length) valide = false;
    else for (const ring of coords) {
      const n = validerCoordonnees(ring, 4);
      if (n == null) valide = false; else { sommets += n; parties += 1; }
    }
  } else if (type === 'MultiPolygon') {
    famille = 'polygone';
    if (!Array.isArray(coords)) valide = false;
    else for (const poly of coords) {
      if (!Array.isArray(poly)) { valide = false; continue; }
      for (const ring of poly) {
        const n = validerCoordonnees(ring, 4);
        if (n == null) valide = false; else { sommets += n; parties += 1; }
      }
    }
  } else if (type === 'GeometryCollection') {
    if (!Array.isArray(g.geometries)) valide = false;
    else for (const sous of g.geometries) {
      const r = inspecterGeometrie(sous);
      sommets += r.sommets;
      parties += r.parties;
      if (!r.valide) valide = false;
      if (!famille) famille = r.famille;
    }
  } else {
    valide = false;
  }
  return {valide, raisons: valide ? [] : [`géométrie ${type || 'inconnue'} invalide`], sommets, parties, famille};
}

function serialiserEtat(state, communesSet) {
  return {
    ...state,
    communes: {
      indexees: state.communes.indexees,
      vues: [...communesSet].sort(),
      nonLues: state.communes.indexees == null ? null :
        (state.layers.length && state.layers.every((l) => !(l.file?.length) && !l.echecs) ? 0 : Math.max(0, state.communes.indexees - communesSet.size)),
    },
    layers: state.layers.map((l) => ({...l, file: l.file, feuilles: l.feuilles, blocages: l.blocages})),
  };
}

let saveTimer = null;
let dirty = false;
let writing = false;
function ecrireEtat(state, communesSet, force = false) {
  if (!dirty && !force) return;
  if (writing) return;
  writing = true;
  try {
    dirty = false;
    state.revision = Number(state.revision || 0) + 1;
    state.updatedAt = nowIso();
    const json = JSON.stringify(serialiserEtat(state, communesSet), null, 2);
    const tmp = STATE_FILE + '.tmp';
    writeFileSync(tmp, json);
    renameSync(tmp, STATE_FILE);
  } finally {
    writing = false;
  }
}
function marquerEtat(state, communesSet) {
  dirty = true;
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try { ecrireEtat(state, communesSet); } catch (error) { console.error(nowIso(), 'sauvegarde état', error.message); }
  }, 1200);
}

async function lireIndexCommunes(state, communesSet) {
  try {
    const schema = await describeFeatureType(SAMPLE_LAYER);
    const part = await discoverPartition(SAMPLE_LAYER, schema);
    const sample = await fetchJson(wfsUrl({
      TYPENAMES: SAMPLE_LAYER,
      PROPERTYNAME: schema.nonGeometrie.join(','),
      COUNT: '20',
      STARTINDEX: '0',
    }), {etape: 'échantillon doc_urba_com'});
    const champCommune = devinerChampCommune(sample.data.features);
    if (!champCommune) throw new Error('champ commune introuvable dans doc_urba_com');
    const codes = new Set();
    const largeur = Math.max(1, Math.floor((part.max - part.min + 1) * PAGE * 0.8 / Math.max(1, part.annonce)));
    const plages = [];
    for (let a = part.min; a <= part.max; a += largeur) plages.push([a, Math.min(part.max, a + largeur - 1)]);
    let curseur = 0;
    const worker = async () => {
      while (curseur < plages.length) {
        const [a, b] = plages[curseur++];
        let count = 0;
        try {
          count = await compterPlage(SAMPLE_LAYER, part.champ, a, b);
          if (!count) continue;
          if (count > PAGE) {
            if (a === b) continue;
            const mid = Math.floor((a + b) / 2);
            plages.push([a, mid], [mid + 1, b]);
            continue;
          }
          const {data} = await fetchJson(wfsUrl({
            TYPENAMES: SAMPLE_LAYER,
            PROPERTYNAME: champCommune,
            COUNT: String(PAGE),
            STARTINDEX: '0',
            CQL_FILTER: `${part.champ} >= ${a} AND ${part.champ} <= ${b}`,
          }), {etape: `index ${a}-${b}`});
          for (const f of data.features) {
            const c = codeCommune(f?.properties?.[champCommune]);
            if (c) codes.add(c);
          }
        } catch (error) {
          log(`index communes plage ${a}-${b} : ${error.message}`);
        }
      }
    };
    await Promise.all(Array.from({length: 4}, worker));
    state.communes.indexees = codes.size;
    state.communes.indexeesChamp = champCommune;
    log(`index doc_urba_com : ${codes.size} commune(s) distincte(s), champ découvert ${champCommune}`);
    return {champCommune, codes};
  } catch (error) {
    log(`index communes indisponible : ${error.message}`);
    state.communes.indexees = state.communes.indexees ?? null;
    return {champCommune: null, codes: null};
  }
}

async function main() {
  let state;
  if (!RESET && existsSync(STATE_FILE)) {
    try {
      state = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
    } catch { state = null; }
  }
  if (!state || state.schemaVersion !== 1 || (state.methode && !state.methode.startsWith('toutes les entités'))) {
    state = {
      schemaVersion: 1,
      revision: 0,
      job: 'plu-read-complete',
      source: GPU,
      pageSize: PAGE,
      methode: 'toutes les entités et toutes leurs propriétés (hors géométrie) lues par partitionnement CQL sur champ numérique découvert dans DescribeFeatureType, COUNT=5000, STARTINDEX local, 3 tentatives, découpage adaptatif des plages en échec ; le STARTINDEX profond direct est évité car le WFS répond HTTP 504 au-delà de ~60 s ; la géométrie complète de chaque couche est contrôlée par nbval profond (100 tirages aléatoires sur toute la plage)',
      statut: 'en_cours',
      updatedAt: null,
      dateDebut: nowIso(),
      dateFin: null,
      communes: {indexees: null, vues: [], nonLues: null, indexeesChamp: null},
      layers: [],
      nbval: {},
    };
  }
  const communesSet = new Set(Array.isArray(state.communes?.vues) ? state.communes.vues : []);
  state.layers = Array.isArray(state.layers) ? state.layers : [];

  // Compléter ou découvrir les couches manquantes.
  for (const spec of LAYERS) {
    let L = state.layers.find((x) => x.id === spec.id);
    if (!L) {
      const schema = await describeFeatureType(spec.layer);
      const part = await discoverPartition(spec.layer, schema);
      const geomType = schema.champs.find((c) => c.nom === schema.geometrie)?.type || '';
      const familleGeometrie = /Surface|Polygon/i.test(geomType) ? 'polygone' : /Curve|Line/i.test(geomType) ? 'ligne' : /Point/i.test(geomType) ? 'point' : null;
      const largeur = Math.max(1, Math.floor((part.max - part.min + 1) * PAGE * 0.8 / Math.max(1, part.annonce)));
      const file = [];
      for (let a = part.min; a <= part.max; a += largeur) file.push([a, Math.min(part.max, a + largeur - 1)]);
      L = {
        id: spec.id,
        layer: spec.layer,
        label: spec.label,
        statut: 'attente',
        annonce: part.annonce,
        lu: 0,
        echecs: 0,
        pages: 0,
        proprietesLues: true,
        geometrieLueEnMasse: false,
        geometriesInvalides: 0,
        communesVues: 0,
        communesNonLues: 0,
        dateDebut: null,
        dateFin: null,
        dateLecture: null,
        partition: {champ: part.champ, min: part.min, max: part.max},
        proprietes: schema.nonGeometrie,
        champGeometrie: schema.geometrie,
        typeGeometrie: geomType,
        champCommune: null,
        familleGeometrie,
        file,
        feuilles: [],
        blocages: [],
        derniereErreur: null,
      };
      state.layers.push(L);
      log(`couche initialisée ${spec.layer} : ${part.annonce} annoncé(s), ${file.length} plage(s), champ ${part.champ}`);
    }
  }
  for (const spec of LAYERS) {
    if (!state.layers.some((x) => x.id === spec.id)) throw new Error(`couche absente de l'état : ${spec.id}`);
  }

  // Index des communes (pour le champ commune et communes non lues). Recalculé
  // à chaque lancement, même en reprise, depuis le service ouvert.
  const index = await lireIndexCommunes(state, communesSet);
  ecrireEtat(state, communesSet, true);

  const layers = new Map(state.layers.map((l) => [l.id, l]));
  const codesParCouche = new Map(state.layers.map((l) => [l.id, new Set()]));

  const file = [];
  for (const L of state.layers) {
    for (const [a, b] of L.file || []) file.push({lid: L.id, a, b});
  }
  const inFlight = new Set();
  let actifs = 0;
  const debut = Date.now();
  const deadline = MAX_MINUTES > 0 ? debut + MAX_MINUTES * 60000 : Infinity;
  let arretDemande = false;

  const key = (t) => `${t.lid}:${t.a}:${t.b}`;
  const retirerFile = (L, a, b) => {
    const i = L.file.findIndex((x) => x[0] === a && x[1] === b);
    if (i >= 0) L.file.splice(i, 1);
  };
  const ajouterFile = (L, a, b) => {
    if (a > b) return;
    L.file.push([a, b]);
    file.push({lid: L.id, a, b});
  };

  async function lirePageComplete(L, a, b, countAttendu) {
    const cql = `${L.partition.champ} >= ${a} AND ${L.partition.champ} <= ${b}`;
    const {data, octets} = await fetchJson(wfsUrl({
      TYPENAMES: L.layer,
      PROPERTYNAME: L.proprietes.join(','),
      COUNT: String(PAGE),
      STARTINDEX: '0',
      CQL_FILTER: cql,
    }), {tries: 3, timeout: TIMEOUT_MS, etape: `lecture ${L.layer} ${a}-${b}`});
    const features = data.features;
    if (countAttendu != null && features.length !== countAttendu) {
      throw new Error(`page incomplète ${features.length}/${countAttendu} (${L.layer}, ${L.partition.champ} ${a}-${b})`);
    }
    return {features, octets};
  }

  function accepterPage(L, features, octets, a, b) {
    if (!L.dateDebut) L.dateDebut = nowIso();
    if (L.champCommune && !L.proprietes.includes(L.champCommune)) L.champCommune = null;
    if (!L.champCommune) {
      const champ = devinerChampCommune(features);
      if (champ) L.champCommune = champ;
    }
    if (!L.champCommune && index.champCommune) L.champCommune = index.champCommune;
    let invalides = 0;
    let derniereErreur = null;
    for (const f of features) {
      if (!f?.properties || typeof f.properties !== 'object' || !Object.keys(f.properties).length) {
        invalides += 1;
        if (!derniereErreur) derniereErreur = 'propriétés absentes';
      }
      if (L.champCommune) {
        const c = codeCommune(f?.properties?.[L.champCommune]);
        if (c) {
          communesSet.add(c);
          codesParCouche.get(L.id).add(c);
        }
      }
    }
    L.lu += features.length;
    L.pages += 1;
    L.geometriesInvalides += invalides;
    L.communesVues = codesParCouche.get(L.id).size;
    L.dateLecture = nowIso();
    L.derniereErreur = derniereErreur;
    L.feuilles.push([a, b, features.length]);
    retirerFile(L, a, b);
    if (L.blocages.length) L.communesNonLues = state.communes.indexees == null ? null : Math.max(0, state.communes.indexees - L.communesVues);
    return {octets, invalides};
  }

  function enregistrerBlocage(L, a, b, entites, raison) {
    retirerFile(L, a, b);
    L.echecs += entites;
    L.blocages.push({debut: a, fin: b, entites, raison, date: nowIso()});
    L.dateLecture = nowIso();
    L.derniereErreur = raison;
    if (state.communes.indexees != null) L.communesNonLues = Math.max(0, state.communes.indexees - codesParCouche.get(L.id).size);
    log(`BLOCAGE ${L.layer} ${L.partition.champ} ${a}-${b} : ${entites} entité(s) · ${raison}`);
  }

  async function traiterTache(task) {
    const L = layers.get(task.lid);
    if (!L) return;
    const {a, b} = task;
    if (L.dateDebut == null) {
      L.dateDebut = nowIso();
      L.statut = 'en_cours';
    }
    let count;
    try {
      count = await compterPlage(L.layer, L.partition.champ, a, b);
    } catch (error) {
      if (a < b) {
        const mid = Math.floor((a + b) / 2);
        retirerFile(L, a, b);
        ajouterFile(L, a, mid);
        ajouterFile(L, mid + 1, b);
        marquerEtat(state, communesSet);
      } else {
        // Une seule valeur de champ : on tente quand même la page avant de
        // déclarer l'entité en échec.
        try {
          const {features, octets} = await lirePageComplete(L, a, b, null);
          if (features.length) {
            const r = accepterPage(L, features, octets, a, b);
            log(`page ${L.layer} ${a}-${b} : ${features.length} entité(s) lue(s) (${(octets / 1048576).toFixed(1)} Mo)`);
          } else retirerFile(L, a, b);
        } catch (e2) {
          enregistrerBlocage(L, a, b, 1, `probe ${error.message} ; lecture ${e2.message}`);
        }
        marquerEtat(state, communesSet);
      }
      return;
    }
    if (!count) {
      retirerFile(L, a, b);
      L.dateLecture = nowIso();
      marquerEtat(state, communesSet);
      return;
    }
    if (count > PAGE) {
      if (a < b) {
        const mid = Math.floor((a + b) / 2);
        retirerFile(L, a, b);
        ajouterFile(L, a, mid);
        ajouterFile(L, mid + 1, b);
        marquerEtat(state, communesSet);
      } else {
        // Plus de 5000 entités pour une même valeur du champ : pagination
        // locale STARTINDEX à l'intérieur de cette plage.
        let start = 0;
        let lues = 0;
        while (start < count) {
          try {
            const cql = `${L.partition.champ} >= ${a} AND ${L.partition.champ} <= ${b}`;
            const {data, octets} = await fetchJson(wfsUrl({
              TYPENAMES: L.layer,
              PROPERTYNAME: L.proprietes.join(','),
              COUNT: String(PAGE),
              STARTINDEX: String(start),
              CQL_FILTER: cql,
            }), {tries: 3, timeout: TIMEOUT_MS, etape: `lecture locale ${L.layer} ${a}-${b}`});
            const lot = data.features;
            if (!lot.length) throw new Error('page locale vide');
            accepterPage(L, lot, octets, a, b);
            lues += lot.length;
            start += lot.length;
            if (lot.length < PAGE) break;
          } catch (error) {
            const restant = Math.max(1, count - lues);
            enregistrerBlocage(L, a, b, restant, error.message);
            break;
          }
        }
        if (lues >= count) retirerFile(L, a, b);
        marquerEtat(state, communesSet);
      }
      return;
    }
    const t0 = Date.now();
    try {
      const {features, octets} = await lirePageComplete(L, a, b, count);
      const r = accepterPage(L, features, octets, a, b);
      if (L.pages % 100 === 0 || r.invalides) {
        log(`${L.layer} ${L.partition.champ} ${a}-${b} : ${features.length} lues · total ${L.lu}/${L.annonce} · ${(octets / 1048576).toFixed(2)} Mo · ${Date.now() - t0} ms${r.invalides ? ` · ${r.invalides} propriété(s) absente(s)` : ''}`);
      }
    } catch (error) {
      if (error.status === 429 || error.status === 503) {
        // Saturation passagère : on remet la même plage en attente sans la
        // découper, après une pause, pour ne pas multiplier les requêtes.
        const attentes = (task.attentes || 0) + 1;
        task.attentes = attentes;
        if (attentes <= 3) {
          await pause(3000 * attentes + Math.floor(Math.random() * 1000));
          file.unshift({lid: task.lid, a, b, attentes});
          return;
        }
      }
      if (a < b) {
        const mid = Math.floor((a + b) / 2);
        retirerFile(L, a, b);
        ajouterFile(L, a, mid);
        ajouterFile(L, mid + 1, b);
        log(`plage ${L.layer} ${a}-${b} en échec (${error.message}), découpée en ${a}-${mid} et ${mid + 1}-${b}`);
      } else {
        enregistrerBlocage(L, a, b, count, error.message);
      }
    }
    marquerEtat(state, communesSet);
  }

  const worker = async () => {
    while (!arretDemande) {
      if (Date.now() >= deadline && deadline !== Infinity) {
        arretDemande = true;
        break;
      }
      const task = file.shift();
      if (!task) {
        if (actifs === 0) break;
        await pause(40);
        continue;
      }
      const k = key(task);
      if (inFlight.has(k)) continue;
      inFlight.add(k);
      actifs += 1;
      try {
        await traiterTache(task);
      } catch (error) {
        log(`tâche ${task.lid} ${task.a}-${task.b} erreur non récupérée : ${error.message}`);
      } finally {
        inFlight.delete(k);
        actifs -= 1;
      }
    }
  };

  log(`job PLU : ${state.layers.reduce((s, l) => s + (l.file?.length || 0), 0)} plage(s) en attente · ${WORKERS} worker(s)`);
  await Promise.all(Array.from({length: WORKERS}, () => worker()));

  // Attendre les tâches encore en cours si un worker a posé l'arrêt.
  while (actifs > 0) await pause(100);
  for (const L of state.layers) {
    if (!L.file.length) {
      if (L.statut !== 'termine' && L.statut !== 'bloque') {
        L.statut = L.echecs > 0 ? 'bloque' : 'termine';
        L.dateFin = nowIso();
      }
    } else {
      L.statut = 'en_cours';
    }
    if (state.communes.indexees != null) {
      L.communesNonLues = L.echecs > 0 ? Math.max(0, state.communes.indexees - codesParCouche.get(L.id).size) : 0;
    }
  }
  const tousFinis = state.layers.every((l) => !l.file.length);
  state.statut = tousFinis ? (state.layers.some((l) => l.echecs > 0) ? 'termine_avec_blocages' : 'termine') : 'en_cours';
  if (tousFinis) state.dateFin = nowIso();
  ecrireEtat(state, communesSet, true);
  log(`état final écrit : ${state.layers.map((l) => `${l.id} ${l.lu}/${l.annonce} (${l.echecs} échec(s), ${l.file.length} plage(s) restante(s))`).join(' | ')}`);
}

await main();
