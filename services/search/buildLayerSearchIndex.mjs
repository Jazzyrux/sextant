/* La construction de l'index de recherche, en un module sans effet de bord.
 *
 * Le script du build et le serveur de développement appellent la même
 * fonction : l'un écrit le fichier, l'autre le sert en mémoire.
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));

/** Les catalogues de langue, lus tels quels : une valeur absente retombe sur le libellé. */
export async function readLocales() {
  const dir = resolve(root, 'src/i18n/locales');
  const names = (await readdir(dir)).filter((name) => name.endsWith('.json')).sort();
  const locales = [];
  for (const name of names) {
    const code = name.replace(/\.json$/, '');
    if (code === 'en') continue;
    const catalogue = JSON.parse(await readFile(resolve(dir, name), 'utf8'));
    locales.push({ code, catalogue });
  }
  return locales;
}

/** Les relevés publiés, quand ils existent : points, unité, heure de lecture. */
export async function readSnapshots() {
  try {
    const raw = await readFile(resolve(root, 'public/data/layers/index.json'), 'utf8');
    const rows = JSON.parse(raw).layers || [];
    return new Map(rows.map((row) => [row.id, row]));
  } catch {
    return new Map();
  }
}

/** Les fiches de qualification versionnées, une par source. */
export async function readFiches() {
  const dir = resolve(root, 'services/pipeline/qualification.fiches');
  const fiches = new Map();
  let names = [];
  try {
    names = (await readdir(dir)).filter((name) => name.endsWith('.json')).sort();
  } catch {
    return fiches;
  }
  for (const name of names) {
    const fiche = JSON.parse(await readFile(resolve(dir, name), 'utf8'));
    if (fiche?.source) fiches.set(fiche.source, fiche);
  }
  return fiches;
}

/** Une couche est définie une fois : le registre, l'atlas et l'atlas local se recoupent. */
function mergeById(rows) {
  const byId = new Map();
  for (const row of rows) {
    const kept = byId.get(row.id);
    if (!kept) {
      byId.set(row.id, { ...row });
      continue;
    }
    for (const [key, value] of Object.entries(row)) {
      if (kept[key] === null || kept[key] === undefined) kept[key] = value;
    }
  }
  return [...byId.values()];
}

/**
 * Écrit l'index, ou le rend sans écrire quand `path` est nul.
 *
 * @param {string|null} path le fichier à écrire
 */
export async function buildLayerSearchIndexFile(path) {
  const { WORLD_LAYERS, LOCAL_ENTRIES } = await import('../../src/worldFeeds/registry.mjs');
  const { ATLAS_GLOBAL_LAYERS } = await import('../../src/layers/atlas/indicators.js');
  const { ATLAS_SOURCE_LAYERS } = await import('../../services/pipeline/atlas.mjs');
  // Les couches linéaires se dessinent par `src/app/layers/geometry.js` ; leur
  // manifeste ne charge pas Cesium, donc l'index les voit sans navigateur.
  const { GEOMETRY_LINE_LAYERS } = await import('../../src/app/layers/geometryManifest.js');
  const { COUNTRY_LABELS } = await import('../../services/pipeline/atlas/sources.mjs');
  const { buildSearchIndex, searchIndexText } = await import('./layerSearchIndex.mjs');

  const [locales, snapshots, fiches] = await Promise.all([
    readLocales(),
    readSnapshots(),
    readFiches(),
  ]);

  const rows = [];
  const push = (layer) => {
    const snapshot = snapshots.get(layer.id);
    // Le compte publié est celui de la source, pas le nombre de points du
    // fichier : une couche servie en maille porte 26 056 276 adresses et
    // quelques milliers de cellules. `count` fait foi quand il existe.
    const count = Number(snapshot?.count);
    rows.push({
      ...layer,
      points: Number.isFinite(count) && count > 0 ? count : (snapshot?.points ?? null),
      // Un relevé à fiches ne pose aucun point : ses lignes comptent aussi.
      records: snapshot?.records ?? null,
      readAt: snapshot?.readAt ?? null,
      unit: layer.unit || snapshot?.unit || null,
      // Le pas de la maille dessinée, en degrés, quand la couche en publie une.
      maille: Number(snapshot?.maille?.pas) > 0 ? Number(snapshot.maille.pas) : null,
    });
  };
  // Une entrée du registre des flux se dessine par la couche `world-feeds` :
  // l'index le dit, et porte son état d'accès pour que la fiche explique le vide.
  //
  // Les entrées locales passent d'abord : quand un identifiant du catalogue et
  // une entrée locale se recoupent, c'est l'entrée locale qui lit les données
  // et qui décrit donc la ligne (`mergeById` garde le premier nom, l'unité et
  // la source). Le catalogue garde son identifiant, jamais la lecture.
  for (const entry of [...LOCAL_ENTRIES, ...WORLD_LAYERS]) {
    push({
      id: entry.id,
      label: entry.label,
      theme: entry.category,
      licence: entry.license || null,
      source: entry.provider || null,
      unit: entry.unit || null,
      fields: entry.fields ? Object.keys(entry.fields) : null,
      acces: entry.access || null,
      raison: entry.reason || null,
      lecteur: 'flux',
    });
  }
  // Une couche linéaire lit son relevé découpé (`<entry>.parts.json`) : elle
  // entre dans l'index comme les autres, sinon personne ne peut l'allumer.
  for (const line of GEOMETRY_LINE_LAYERS) {
    // Le compte publié est celui du relevé de l'entrée : la couche linéaire
    // s'appelle `lignes-france-risques`, son relevé `france-georisques`.
    const releve = snapshots.get(line.entry || line.id);
    const compte = Number(releve?.count);
    push({
      id: line.id,
      label: line.label,
      theme: 'tracés',
      licence: line.source || null,
      source: line.source || null,
      unit: releve?.unit || null,
      fields: null,
      lecteur: 'lignes',
    });
    if (Number.isFinite(compte) && compte > 0) rows[rows.length - 1].points = compte;
  }
  for (const indicator of ATLAS_GLOBAL_LAYERS) {
    push({
      id: indicator.id,
      label: indicator.label,
      theme: indicator.theme,
      licence: null,
      provider: null,
      unit: null,
      fields: null,
    });
  }
  // Une source de l'atlas se dessine à travers l'indicateur qui la contient :
  // l'index le dit, pour que la recherche n'ait pas à charger l'atlas.
  const indicateurDe = new Map();
  for (const indicator of ATLAS_GLOBAL_LAYERS) {
    for (const member of indicator.members || []) {
      const id = typeof member === 'string' ? member : member?.layerId;
      if (id && !indicateurDe.has(id)) indicateurDe.set(id, indicator.id);
    }
  }
  for (const source of ATLAS_SOURCE_LAYERS) {
    const indicateur = indicateurDe.get(source.id) || source.indicator || null;
    push({
      id: source.id,
      indicateur,
      label: source.label,
      theme: source.theme,
      country: source.country,
      // Le pays se cherche par son nom : « France » trouve une source « FR ».
      countryName: source.country ? COUNTRY_LABELS[source.country] || null : null,
      area: source.area || null,
      licence: source.licence || null,
      source: source.dataset || source.portal || null,
      unit: null,
      fields: source.fields ? Object.keys(source.fields) : null,
      // Une source sans coordonnée est posée à un point dérivé : la fiche le dit.
      pointDerive: source.positionBasis
        ? { base: source.positionBasis, source: source.positionSource || null }
        : null,
      lecteur: indicateur ? 'atlas' : source.resourceUrl ? 'source' : null,
    });
  }

  const layers = mergeById(rows);
  const known = new Set(layers.map((layer) => layer.id));
  // Une fiche sans couche vivante entre quand même : elle est du savoir.
  for (const fiche of fiches.values()) {
    if (known.has(fiche.source)) continue;
    layers.push({ id: fiche.source, label: fiche.source, points: null, readAt: null });
  }

  const index = buildSearchIndex({ layers, fiches, locales });
  const text = searchIndexText(index);
  if (path) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, text);
  }
  return { index, text };
}
