#!/usr/bin/env node
/**
 * Écrit `public/data/layers/<id>.json` depuis Wikidata : les objets d'une
 * classe, au point publié `P625`, avec leur libellé anglais et leur pays.
 *
 * Une couche du globe lit ce relevé cuit quand la page est servie sans
 * serveur — c'est le cas de `nuclear-plants`, vide tant que le fichier
 * manquait. Aucun plafond de points : la classe entière est écrite, et le
 * compte publié est celui des points écrits.
 *
 * Usage :
 *   node scripts/fetch-wikidata-places.mjs nuclear-plants Q134447 "Nuclear power plants" centrales
 *
 * L'index QLever rend la classe entière ; le service de requête de Wikidata
 * coupe à 60 s sur les grosses classes.
 */
import fs from 'node:fs/promises';
import path from 'node:path';

const QLEVER = 'https://qlever.dev/api/wikidata';
const PREFIXES = [
  'PREFIX wdt: <http://www.wikidata.org/prop/direct/>',
  'PREFIX wd: <http://www.wikidata.org/entity/>',
  'PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>',
].join('\n');

function query(classId) {
  return [
    PREFIXES,
    'SELECT ?item ?label ?coord ?country WHERE {',
    `  ?item wdt:P31/wdt:P279* wd:${classId}; wdt:P625 ?coord.`,
    '  ?item rdfs:label ?label. FILTER(LANG(?label) = "en")',
    '  OPTIONAL {',
    '    ?item wdt:P17 ?c.',
    '    ?c rdfs:label ?country. FILTER(LANG(?country) = "en")',
    '  }',
    '}',
    'ORDER BY ?item',
  ].join('\n');
}

/** « POINT(2.35 48.85) » → `{lon, lat}`, ou null. */
function pointOf(wkt) {
  const match = /POINT\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s*\)/i.exec(String(wkt || ''));
  if (!match) return null;
  const lon = Number(match[1]);
  const lat = Number(match[2]);
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  return { lon, lat };
}

async function fetchRows(classId) {
  const url = `${QLEVER}?query=${encodeURIComponent(query(classId))}`;
  const response = await fetch(url, {
    headers: { Accept: 'application/sparql-results+json' },
  });
  if (!response.ok) throw new Error(`QLever HTTP ${response.status}`);
  const body = await response.json();
  const rows = body?.results?.bindings;
  if (!Array.isArray(rows)) throw new Error('QLever : réponse sans bindings');
  return rows;
}

/** Un point par objet : deux libellés ne font pas deux centrales. */
function pointsOf(rows) {
  const byItem = new Map();
  for (const row of rows) {
    const item = row?.item?.value;
    const point = pointOf(row?.coord?.value);
    if (!item || !point) continue;
    const label = String(row?.label?.value || '').trim();
    const country = String(row?.country?.value || '').trim();
    const previous = byItem.get(item);
    // Un objet sans libellé anglais garde son identifiant : jamais de trou.
    const title = label || previous?.title || item.split('/').pop();
    byItem.set(item, {
      lon: point.lon,
      lat: point.lat,
      title,
      meta: `${country || 'pays non publié'} · position : Wikidata`,
    });
  }
  return [...byItem.values()].sort((left, right) =>
    left.title.localeCompare(right.title, 'en'),
  );
}

const [id, classId, label = id, unit = 'points'] = process.argv.slice(2);
if (!id || !classId) {
  console.error(
    'usage : node scripts/fetch-wikidata-places.mjs <id> <classId> [label] [unit]',
  );
  process.exit(1);
}

const rows = await fetchRows(classId);
const points = pointsOf(rows);
if (!points.length) throw new Error(`${id} : aucun objet géolocalisé pour ${classId}`);

const snapshot = {
  ok: true,
  readAt: Date.now(),
  id,
  label,
  provider: 'Wikidata',
  sourceUrl: `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(query(classId))}`,
  attribution: 'Source : Wikidata, CC0 1.0',
  license: 'CC0 1.0 (Wikidata)',
  unit,
  count: points.length,
  meta: {
    Classe: classId,
    'Objets géolocalisés': String(points.length),
  },
  points,
  drawn: points.length,
  snapshot: true,
};

const file = path.join('public', 'data', 'layers', `${id}.json`);
await fs.writeFile(file, `${JSON.stringify(snapshot)}\n`);
console.log(
  `${id} : ${points.length} points écrits dans ${file} (${Math.round((await fs.stat(file)).size / 1024)} ko)`,
);
