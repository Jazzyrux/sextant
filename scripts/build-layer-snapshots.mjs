#!/usr/bin/env node
/**
 * Écrit un relevé statique par couche lisible, dans le paquet publié.
 *
 * Un site hébergé est statique : `GET /api/world/read?id=…` y renvoie la page
 * elle-même, donc aucun point ne se dessine. Ce script interroge chaque lecteur
 * de couche, une fois, et écrit le résultat dans `public/data/layers/<id>.json`
 * — le même contenu que la route : points, fiches, compte, en-tête de fraîcheur
 * (licence, attribution), et l'heure de lecture. Les fichiers sont versionnés :
 * `npm run build` les copie tels quels dans `dist/`, sans réseau.
 *
 * Le fichier et l'index passent par `scripts/lib/ecrire-releve.mjs` : une seule
 * version de l'écriture, la même que les autres relevés du dépôt. L'index garde
 * les lignes des couches non relues, pour qu'une relecture d'une seule couche
 * ne fasse pas disparaître les autres.
 *
 * Une couche dont la source ne répond pas garde son relevé précédent : un
 * échec de lecture n'est jamais écrit à la place d'un relevé, et le script sort
 * avec le code 1 pour le dire.
 *
 * Le catalogue prend le même chemin : la route `/api/world/catalogue` répond
 * sans réseau, donc son relevé `public/data/catalogue.json` est écrit à côté
 * des couches, par le même gestionnaire de route. Sans lui, le panneau
 * « MONDE EN DIRECT » d'un site statique lit la page HTML de l'hôte.
 *
 * Usage :
 *   node scripts/build-layer-snapshots.mjs            # écrit public/data/layers
 *   node scripts/build-layer-snapshots.mjs --check    # vérifie les fichiers, sans réseau
 *   node scripts/build-layer-snapshots.mjs --catalogue-seul  # seul le catalogue
 *   node scripts/build-layer-snapshots.mjs --id datacenters  # une couche seule
 *   node scripts/build-layer-snapshots.mjs <dossier>  # écrit ailleurs
 */
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ecrireReleve, texteReleve } from './lib/ecrire-releve.mjs';
import { fusionnerIndex } from '../services/pipeline/indexLock.mjs';
import { countryCentre, countryCentrePoint } from '../services/pipeline/countryCentre.mjs';
import { singleCountryPointRefusal } from '../services/pipeline/atlas/singlePoint.mjs';
import {
  LOCAL_ENTRIES,
  WORLD_LAYERS,
  isReadable,
  worldEntry,
} from '../src/worldFeeds/registry.mjs';
import { createWorldFeedsHandler } from '../server/providers/worldFeeds.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const check = args.includes('--check');
const catalogueOnly = args.includes('--catalogue-seul');
// `--id <couche>` names the layers to read; every other word is the output
// folder. A value after `--id` is never read as a folder.
const selected = [];
// `--atlas <source>` nomme une source d'atlas : elle se lit par le runtime de
// l'atlas (GeoJSON, CSV, WFS, fichier protobuf…), pas par le registre des flux.
const atlasSelected = [];
const positional = [];
for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  if (arg === '--id') {
    selected.push(args[index + 1]);
    index += 1;
    continue;
  }
  if (arg === '--atlas') {
    atlasSelected.push(args[index + 1]);
    index += 1;
    continue;
  }
  if (arg.startsWith('--')) continue;
  positional.push(arg);
}
const target = positional[0];
const outDir = resolve(root, target || 'public/data/layers');
// The catalogue sits beside the layer directory: data/layers/*.json and
// data/catalogue.json share the one `data` folder of the published package.
const dataDir = resolve(outDir, '..');
const cataloguePath = resolve(dataDir, 'catalogue.json');
const indexPath = resolve(outDir, 'index.json');

/**
 * Les entrées qu'un lecteur sait lire ici, sans clé, et qui sont des couches.
 * Une entrée déclarée deux fois est une couche, pas deux : l'index ne la porte
 * qu'une fois.
 */
export function readableLayerIds() {
  return [
    ...new Set(
      [...WORLD_LAYERS, ...LOCAL_ENTRIES]
        .filter((entry) => isReadable(entry))
        .map((entry) => entry.id),
    ),
  ];
}

function fileName(id) {
  return `${id}.json`;
}

function bytesOf(text) {
  return Buffer.byteLength(text, 'utf8');
}

async function readSnapshot(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return null;
  }
}

/** La réponse d'une route, sans passer par un serveur : même code, même corps. */
function routeBody(handler, path) {
  return new Promise((resolve, reject) => {
    let status = 200;
    const res = {
      writeHead(code) {
        status = code;
      },
      end(body) {
        try {
          resolve({ status, body: JSON.parse(body) });
        } catch (error) {
          reject(error);
        }
      },
    };
    Promise.resolve(handler({ method: 'GET', url: path }, res)).catch(reject);
  });
}

/**
 * Écrit le relevé du catalogue : le corps de `/api/world/catalogue`, sans
 * réseau. Le panneau lit ce fichier quand la route ne répond pas en JSON.
 */
async function writeCatalogue(handler) {
  const { status, body } = await routeBody(handler, '/catalogue');
  if (status !== 200 || body?.ok !== true)
    throw new Error(`la route du catalogue a répondu ${status}`);
  const snapshot = {
    ...body,
    snapshot: {
      path: 'data/catalogue.json',
      writtenAt: new Date().toISOString(),
    },
  };
  const text = texteReleve(snapshot);
  await ecrireReleve({
    path: cataloguePath,
    payload: snapshot,
    label: 'catalogue.json',
  });
  const summary = snapshot.summary || {};
  console.log(
    `catalogue.json · ${summary.layers} couches · ${summary.feeds} flux · ${bytesOf(text)} octets`,
  );
}

/**
 * Le catalogue vient du registre local, sans réseau : on vérifie ce que le
 * build écrira, et, quand un relevé est déjà publié, qu'il dit la même chose.
 */
async function checkCatalogue(handler) {
  const { status, body } = await routeBody(handler, '/catalogue');
  const summary = body?.summary || {};
  const layers = body?.layers?.length || 0;
  const feeds = body?.feeds?.length || 0;
  if (
    status !== 200 ||
    body?.ok !== true ||
    layers !== summary.layers ||
    feeds !== summary.feeds
  ) {
    console.error(
      `catalogue · compteurs faux : ${layers}/${summary.layers} couches, ${feeds}/${summary.feeds} flux`,
    );
    return false;
  }
  const published = await readSnapshot(cataloguePath);
  if (
    published &&
    (published.summary?.layers !== layers || published.summary?.feeds !== feeds)
  ) {
    console.error(`${cataloguePath} · relevé publié en retard sur le registre`);
    return false;
  }
  console.log(
    `catalogue · ${layers} couches · ${feeds} flux${published ? ' · relevé publié à jour' : ' · écrit par le build'}`,
  );
  return true;
}

/**
 * Un relevé écrit depuis une source d'atlas.
 *
 * La lecture est celle du runtime de l'atlas, une seule fois pour toutes les
 * sources : GeoJSON, CSV, WFS, fichier protobuf. Une surface est réduite à son
 * centroïde, un tracé à son milieu ; le point dérivé porte sa base dans le
 * relevé, jamais dans une note à part.
 */
async function publishAtlasSource(id) {
  const { atlasSourceLayer, loadSourceSnapshot } = await import(
    '../services/pipeline/atlas/runtime.mjs'
  );
  const layer = atlasSourceLayer(id);
  if (!layer) return { ok: false, refus: true, message: `source d'atlas inconnue : ${id}` };
  const snapshot = await loadSourceSnapshot(id, { force: true });
  // Une couche volumineuse (la BAN : toute la France) vit dans son magasin.
  // Le relevé publie son compte et son index, jamais 27 millions de points
  // recopiés ; le service les sert par fenêtre, page ou maille.
  if (snapshot.external === true) {
    const externalReadAt = Date.parse(snapshot.generatedAt);
    // Le site statique ne joint pas le magasin : la couche y dessine une maille
    // calculée sur les points réels, et le fichier porte le compte total. Le
    // point exact reste servi par fenêtre par le service, jamais recopié ici.
    // Une maille trop dense s'élargit jusqu'à tenir dans une réponse, et le pas
    // retenu est celui qui est écrit — jamais un plafond caché.
    // La maille de la BAN est de 500 m : 0,0045° de latitude (≈ 500 m).
    // Aucun plafond de cellules : une maille plus dense s'élargit seulement
    // si le magasin ne peut pas rendre toutes ses cellules d'un coup, et le
    // pas retenu est celui qui est écrit.
    const { points: cells, step } = mailleOf(layer, 0.0045, Number.MAX_SAFE_INTEGER);
    const total = Number(snapshot.stored) || 0;
    // Une maille de 500 m sur la France entière fait plus que la limite de
    // fichier du déploiement : les cellules partent en morceaux, chacun sous
    // la limite, et le relevé racine les nomme. Aucune cellule n'est perdue.
    const morceaux = await ecrireMailleEnMorceaux(outDir, id, cells);
    return {
      ok: true,
      id,
      label: layer.label || id,
      unit: 'points',
      count: total,
      sourceUrl: layer.datasetUrl || layer.resourceUrl || null,
      license: layer.licence || null,
      attribution: [layer.dataset, layer.portal].filter(Boolean).join(' — ') || null,
      readAt: Number.isFinite(externalReadAt) ? externalReadAt : Date.now(),
      points: morceaux ? [] : cells,
      ...(morceaux
        ? {
            parts: morceaux.parts,
            partsBytes: morceaux.octets,
            maxPartBytes: morceaux.plusGros,
          }
        : {}),
      ...(step ? { maille: { pas: step, cellules: cells.length } } : {}),
      external: true,
      store: snapshot.store || 'store',
      departments: snapshot.departments || [],
      failed: snapshot.failed || [],
      meta: {
        Pays: layer.country || null,
        Zone: layer.area || null,
        'Points lus': String(total),
        'Points sans coordonnée': String(snapshot.withoutCoordinates ?? 0),
        ...(step
          ? {
              Maille: `${mailleMetres(step)} m (${step}°)`,
              Cellules: String(cells.length),
            }
          : {}),
        Magasin: snapshot.store || 'store',
      },
    };
  }
  const points = snapshot.points.map((point) => ({
    lon: point.lon,
    lat: point.lat,
    title: point.name || point.label || layer.label,
    meta: [
      point.category,
      point.locality,
      point.positionEstimated
        ? `position : ${point.positionBasis || 'dérivée'}`
        : 'position : source',
    ]
      .filter(Boolean)
      .join(' · '),
  }));
  // Un relevé à un seul point qui prétend couvrir le pays entier est refusé,
  // sauf si le recensement a déclaré son repli avec ses comptes.
  const singlePointRefusal = singleCountryPointRefusal(snapshot);
  if (singlePointRefusal)
    return { ok: false, refus: true, message: singlePointRefusal };
  if (!points.length) {
    const skipped = Object.entries(snapshot.skipped || {})
      .map(([why, n]) => `${n} ${why}`)
      .join(', ');
    // Un relevé de recensement dit lui-même s'il a le droit au repli : le
    // recensement complet et sans point le pose déjà comme point. S'il n'y a
    // pas de point et que le recensement n'est pas abouti, le publieur ne
    // fabrique rien : le refus est daté dans `docs/COUCHES-INDISPONIBLES.md`.
    const census = snapshot.census || null;
    if (census && census.fallback !== true)
      return {
        ok: false,
        refus: true,
        message: `recensement CKAN non abouti (${census.fallbackReason || census.scanStatus || 'incomplet'})`,
      };
    // La règle du projet : toute donnée localisable est posée. Une source qui
    // nomme un pays mais ne donne aucune coordonnée est posée au centre de la
    // forme de ce pays, et le relevé le déclare. Jamais une position plus fine
    // que ce que la source dit.
    const centre = countryCentre(layer.country || snapshot.country);
    if (!centre) {
      return {
        ok: false,
        refus: true,
        message: `aucun point plaçable (${skipped || 'aucune géométrie dans la réponse'})`,
      };
    }
    const fallbackReadAt = Date.parse(snapshot.generatedAt);
    return {
      ok: true,
      id,
      label: layer.label || id,
      unit: 'points',
      count: 1,
      sourceUrl: layer.resourceUrl || layer.datasetUrl || null,
      license: layer.licence || null,
      attribution: [layer.dataset, layer.portal].filter(Boolean).join(' — ') || null,
      readAt: Number.isFinite(fallbackReadAt) ? fallbackReadAt : Date.now(),
      points: [countryCentrePoint(layer.label || id, centre)],
      positionEstimated: true,
      positionBasis: centre.basis,
      position: {
        estimated: true,
        basis: centre.basis,
        country: centre.name,
        code: centre.code3,
      },
      meta: {
        Pays: layer.country || null,
        Zone: layer.area || null,
        "Points sans coordonnée": String(snapshot.withoutCoordinates ?? 0),
        "Positions dérivées": '1',
        Position: `centre du pays — ${centre.name} (${centre.code3})`,
        ...(skipped ? { "Lignes écartées": skipped } : {}),
      },
    };
  }
  const readAt = Date.parse(snapshot.generatedAt);
  // Un point publié porte sa propre coordonnée ; un point estimé dit sur quoi il
  // repose (centroïde d'une surface, milieu d'un tracé, position de la couche).
  const derived = snapshot.points.filter((point) => point.positionEstimated).length;
  // Un point de couverture dit, dans le relevé publié, pourquoi il est là et ce
  // que le recensement a réellement examiné.
  const coverage =
    snapshot.census?.fallback === true
      ? snapshot.points.find((point) => point.coverage)?.coverage || {
          reason: snapshot.census.fallbackReason || 'aucun point après recensement complet',
          examined: snapshot.census.examined ?? null,
          connected: snapshot.census.connected ?? null,
        }
      : null;
  return {
    ok: true,
    id,
    label: layer.label || id,
    unit: 'points',
    count: points.length,
    sourceUrl: layer.resourceUrl || layer.datasetUrl || null,
    license: layer.licence || null,
    attribution: [layer.dataset, layer.portal].filter(Boolean).join(' — ') || null,
    readAt: Number.isFinite(readAt) ? readAt : Date.now(),
    points,
    // Plus aucun plafond de dessin : un `limite` ne dit plus « on a coupé »,
    // seulement « la source annonce plus que ce qu'elle a rendu ».
    ...(snapshot.truncated
      ? {
          limite: {
            pointsLus: points.length,
            publieParSource: snapshot.publie ?? snapshot.count,
            champ: 'points lus',
          },
        }
      : {}),
    ...(coverage ? { coverage } : {}),
    meta: {
      Pays: layer.country || null,
      Zone: layer.area || null,
      "Points sans coordonnée": String(snapshot.withoutCoordinates ?? 0),
      ...(derived ? { 'Positions dérivées': String(derived) } : {}),
      ...(coverage
        ? {
            Recensement: `${coverage.examined ?? '?'} jeux examinés · ${coverage.connected ?? 0} connectés · ${coverage.reason}`,
          }
        : {}),
    },
  };
}

/**
 * La maille d'une couche à magasin : une cellule par carré, avec le compte de
 * ses points réels. Le pas s'élargit tant que la réponse dépasse `cap`.
 *
 * Le pas de départ est de 0,02° (environ 2,2 km) : une maille de 500 m sur la
 * France entière dépasse 200 000 cellules et pèse plus que la page ne peut
 * lire. Le point exact, lui, reste servi par fenêtre par le service.
 *
 * @param {object} layer la couche d'atlas, qui sait interroger son magasin
 * @param {number} base le pas de départ, en degrés
 * @param {number} cap le nombre de cellules qu'une réponse peut porter
 * @returns {{points: object[], step: number|null}}
 */
function mailleOf(layer, base, cap) {
  if (typeof layer.query !== 'function') return { points: [], step: null };
  let step = base;
  for (;;) {
    const grid = layer.query({ grid: step, limit: cap });
    const cells = (grid?.points || []).map((cell) => ({
      lon: cell.lon,
      lat: cell.lat,
      count: Number(cell.count) || 0,
      title: `${Number(cell.count) || 0} adresses`,
    }));
    if (grid?.hasMore !== true || step >= 0.16)
      return { points: cells, step };
    step *= 2;
  }
}

/**
 * Écrit la maille d'une couche en morceaux, quand un seul fichier dépasse la
 * limite du déploiement (25 Mio). Un morceau porte ses cellules entières ; le
 * relevé racine les nomme dans `parts`, avec le compte et la taille de chacun.
 *
 * @param {string} outDir le dossier des relevés
 * @param {string} id la couche
 * @param {object[]} cells les cellules de la maille, dans l'ordre rendu
 * @returns {Promise<null|{parts: object[], octets: number, plusGros: number}>}
 */
async function ecrireMailleEnMorceaux(outDir, id, cells) {
  const corps = cells.map((cell) => JSON.stringify(cell));
  const octets = corps.reduce((sum, texte) => sum + Buffer.byteLength(texte) + 1, 0);
  if (octets <= MAX_RELEVE_BYTES) return null;
  const parts = [];
  let lot = [];
  let lotOctets = 0;
  const ecrire = async () => {
    if (!lot.length) return;
    const numero = parts.length + 1;
    const file = `${id}.part-${String(numero).padStart(2, '0')}.json`;
    const payload = { ok: true, id, part: numero, points: lot };
    const texte = `${JSON.stringify(payload)}\n`;
    await writeFile(resolve(outDir, file), texte);
    parts.push({ file, points: lot.length, bytes: Buffer.byteLength(texte) });
    lot = [];
    lotOctets = 0;
  };
  for (const cell of cells) {
    const taille = Buffer.byteLength(JSON.stringify(cell)) + 1;
    if (lot.length && lotOctets + taille > MAX_RELEVE_BYTES) await ecrire();
    lot.push(cell);
    lotOctets += taille;
  }
  await ecrire();
  const plusGros = Math.max(...parts.map((part) => part.bytes));
  console.log(
    `${id} · maille en ${parts.length} morceaux · plus gros ${plusGros} octets`,
  );
  return { parts, octets, plusGros };
}

/** La limite de fichier du déploiement, avec une marge. */
const MAX_RELEVE_BYTES = 18 * 1024 * 1024;

/** Un pas en degrés, dit en mètres de latitude — la maille n'est pas carrée. */
function mailleMetres(step) {
  return Math.round(Number(step) * 111_320);
}

/** The manifest row of one written relevé. */
function manifestRow(payload, bytes) {
  return {
    id: payload.id,
    label: payload.label || payload.id,
    unit: payload.unit || 'points',
    count: payload.count ?? null,
    // Une maille découpée porte ses cellules dans ses morceaux : la ligne
    // d'index annonce alors le compte des cellules, jamais zéro.
    points: Math.max(
      Array.isArray(payload.points) ? payload.points.length : 0,
      Number(payload.maille?.cellules) || 0,
    ),
    records: Array.isArray(payload.records) ? payload.records.length : 0,
    ...(payload.external ? { external: true, store: payload.store || null } : {}),
    // Le pas de la maille publiée, lu par l'index de recherche et par la fiche.
    ...(Number(payload.maille?.pas) > 0 ? { maille: payload.maille } : {}),
    readAt: payload.readAt ?? null,
    bytes,
  };
}

async function main() {
  // Les sources d'atlas se lisent ici aussi : `--id ckan-ca` est un identifiant
  // lisible, et une passe complète les régénère avec les autres relevés.
  const { ATLAS_SOURCE_LAYERS } = await import(
    '../services/pipeline/atlas/runtime.mjs'
  );
  const atlasIds = ATLAS_SOURCE_LAYERS.map((source) => source.id);
  const allIds = [...new Set([...readableLayerIds(), ...atlasIds])];
  const unknown = selected.filter((id) => !allIds.includes(id));
  if (unknown.length) {
    console.error(`couche non lisible ici : ${unknown.join(', ')}`);
    process.exit(1);
  }
  const ids = selected.length ? selected : allIds;

  // Reconstruction de l'index depuis les fichiers présents : deux lectures
  // simultanées écrivent chacune leur relevé, mais l'index se refait ensuite
  // sur ce que le dossier contient réellement.
  if (args.includes('--reindex')) {
    const { ATLAS_SOURCE_LAYERS } = await import(
      '../services/pipeline/atlas/runtime.mjs'
    );
    const names = (await readdir(outDir)).filter(
      (name) => name.endsWith('.json') && name !== 'index.json',
    );
    const rowsById = new Map();
    for (const name of names) {
      const payload = await readSnapshot(resolve(outDir, name));
      if (!payload || payload.ok !== true) continue;
      const bytes = (await stat(resolve(outDir, name))).size;
      rowsById.set(payload.id || name.replace(/\.json$/, ''), manifestRow(payload, bytes));
    }
    const atlasIds = ATLAS_SOURCE_LAYERS.map((source) => source.id);
    const order = [...new Set([...allIds, ...atlasIds, ...[...rowsById.keys()].sort()])];
    const index = await fusionnerIndex({
      indexPath,
      rows: [...rowsById.values()],
      order,
      replace: true,
      ecrire: ecrireReleve,
    });
    console.log(`${index.layers.length} relevés réindexés · ${outDir}`);
    process.exit(0);
  }

  // Une source d'atlas se lit par le runtime de l'atlas et s'écrit comme les
  // autres : même fichier, même index, même ligne de manifeste.
  if (atlasSelected.length) {
    await mkdir(outDir, { recursive: true });
    // Les lignes du lot ; la fusion dans l'index se fait sous verrou, en
    // relisant l'index : deux lectures simultanées ne s'effacent plus.
    const rows = [];
    let failed = 0;
    for (const id of atlasSelected) {
      let payload;
      try {
        payload = await publishAtlasSource(id);
      } catch (error) {
        payload = { ok: false, message: String(error?.message || error) };
      }
      if (payload?.ok !== true) {
        // Un refus est une observation : il sort sur la sortie standard, avec
        // son motif, et ne casse pas les autres couches du lot.
        console.log(`refus ${id} : ${payload?.message || 'lecture sans résultat'}`);
        failed += 1;
        continue;
      }
      const snapshot = {
        ...payload,
        snapshot: {
          entry: id,
          path: `data/layers/${fileName(id)}`,
          writtenAt: new Date().toISOString(),
        },
      };
      await ecrireReleve({
        path: resolve(outDir, fileName(id)),
        payload: snapshot,
        label: fileName(id),
      });
      const bytes = bytesOf(texteReleve(snapshot));
      rows.push(manifestRow(snapshot, bytes));
      console.log(
        `${fileName(id)} · ${snapshot.count} ${snapshot.unit || 'points'} · ${bytes} octets`,
      );
    }
    const index = await fusionnerIndex({ indexPath, rows, order: allIds, ecrire: ecrireReleve });
    console.log(`${failed} refus · ${index.layers.length} relevés · ${outDir}`);
    process.exit(0);
  }

  if (check) {
    let missing = 0;
    if (!(await checkCatalogue(createWorldFeedsHandler({}).handle)))
      missing += 1;
    const publishedIndex = await readSnapshot(indexPath);
    const indexed = new Set((publishedIndex?.layers || []).map((row) => row.id));
    let layersMissing = 0;
    for (const id of ids) {
      const path = resolve(outDir, fileName(id));
      const payload = await readSnapshot(path);
      if (!payload || payload.ok !== true) {
        console.error(`manquant ou illisible : ${fileName(id)}`);
        layersMissing += 1;
        missing += 1;
        continue;
      }
      if (!indexed.has(id)) {
        console.error(`absent de index.json : ${fileName(id)}`);
        missing += 1;
      }
      const bytes = (await stat(path)).size;
      console.log(
        `${fileName(id)} · ${payload.count} ${payload.unit || 'points'} · ${payload.points?.length || 0} points · ${bytes} octets`,
      );
    }
    console.log(
      `${ids.length - layersMissing}/${ids.length} relevés lisibles dans ${outDir}`,
    );
    process.exit(missing ? 1 : 0);
  }

  await mkdir(outDir, { recursive: true });
  const reader = createWorldFeedsHandler({});
  // Relecture d'une couche : les lignes des autres restent dans l'index.
  const rowsById = new Map();
  const previousIndex = await readSnapshot(indexPath);
  for (const row of previousIndex?.layers || [])
    if (row?.id) rowsById.set(row.id, row);
  let failed = 0;
  let total = 0;

  // The catalogue needs no network: it is written before any layer, so a site
  // published after a failed read still shows its list.
  await writeCatalogue(reader.handle);
  if (catalogueOnly) {
    process.exit(0);
  }

  for (const id of ids) {
    const entry = worldEntry(id);
    const payload = atlasIds.includes(id)
      ? await publishAtlasSource(id)
      : await reader.read(entry);
    const path = resolve(outDir, fileName(id));
    if (payload?.ok !== true) {
      const kept = rowsById.get(id);
      console.error(
        `échec ${id} : ${payload?.reason || 'lecture impossible'}` +
          (kept ? ' — relevé précédent conservé' : ' — aucun relevé'),
      );
      failed += 1;
      continue;
    }
    const snapshot = {
      ...payload,
      // Une lecture coupée écrit sa coupe : `pointsStockes`, le total publié et
      // le champ compté. Un plafond muet est ce que ce fichier refuse.
      ...(payload.truncated && !payload.limite
        ? {
            limite: {
              pointsStockes: Array.isArray(payload.points) ? payload.points.length : 0,
              publieParSource: Number(payload.publie ?? payload.count) || 0,
              champ: 'points lus',
            },
          }
        : {}),
      // The file names itself: a reader holding it knows its entry.
      snapshot: {
        entry: id,
        path: `data/layers/${fileName(id)}`,
        writtenAt: new Date().toISOString(),
      },
    };
    await ecrireReleve({ path, payload: snapshot, label: fileName(id) });
    const bytes = bytesOf(texteReleve(snapshot));
    total += bytes;
    rowsById.set(id, manifestRow(snapshot, bytes));
    console.log(
      `${fileName(id)} · ${snapshot.count} ${snapshot.unit || 'points'} · ${rowsById.get(id).points} points · ${bytes} octets`,
    );
  }

  // The route and the files are the same payload; the index names only the
  // ones the directory holds, in the registry's order. La fusion relit l'index
  // sous verrou : une ligne écrite entre-temps n'est pas perdue.
  const index = await fusionnerIndex({
    indexPath,
    rows: [...rowsById.values()],
    order: allIds,
    ecrire: ecrireReleve,
  });
  const indexText = texteReleve(index);

  console.log(
    `${index.layers.length}/${allIds.length} relevés · ${total} octets + index ${bytesOf(indexText)} octets · ${outDir}`,
  );
  process.exit(failed ? 1 : 0);
}

await main();
