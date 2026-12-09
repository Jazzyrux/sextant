/**
 * Modèle de l'API des registres — lecture seule des sorties de chaîne.
 *
 * Rien n'est inventé ici : chaque objet est construit à partir d'un fichier
 * réellement versionné dans `chain/<ISO>/`. Le modèle ne contacte aucun réseau
 * et n'écrit aucun fichier. Si un fichier manque, le pays est simplement moins
 * avancé ; il n'est jamais complété par une valeur par défaut flatteuse.
 *
 * Les états de source (proven / partial / untested) sont définis dans
 * `sources.mjs`, avec la règle des trois conditions pour `proven`.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  DataError,
  buildSource,
  compactIdentifiers,
  pickOperator,
  readJson,
} from './sources.mjs';

export { DataError };
export const SOURCE_STATES = Object.freeze(['proven', 'partial', 'untested']);
export const STAGES = Object.freeze(['step1', 'step2', 'step3']);

function fingerprint(root, relPath) {
  const abs = path.join(root, relPath);
  try {
    const buf = fs.readFileSync(abs);
    return {
      path: relPath,
      bytes: buf.length,
      sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    };
  } catch {
    return null;
  }
}

/**
 * Découvre les dossiers `chain/<ISO>` qui portent un maillon 1.
 *
 * On garde le nom réel du dossier (`dir`) et le code public (`iso2`). Sinon un
 * dossier `chain/ao` serait filtré puis relu sous `chain/AO` : sur un système de
 * fichiers sensible à la casse, le pays disparaîtrait sans un mot.
 */
function chainDirs(root) {
  const base = path.join(root, 'chain');
  let entries;
  try {
    entries = fs.readdirSync(base, { withFileTypes: true });
  } catch {
    return [];
  }
  const found = entries
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .filter((name) => /^[A-Za-z]{2}$/.test(name))
    .filter((name) => fs.existsSync(path.join(base, name, 'step1-sources.json')))
    .map((name) => ({ dir: name, iso2: name.toUpperCase() }))
    .sort((a, b) => a.iso2.localeCompare(b.iso2));

  const seen = new Map();
  for (const entry of found) {
    if (seen.has(entry.iso2)) {
      throw new DataError(`code pays en double : chain/${seen.get(entry.iso2)} et chain/${entry.dir}`);
    }
    seen.set(entry.iso2, entry.dir);
  }
  return found;
}

// Maillon 1 découpé (`step1-sources-part2.json`, …) : fusion par `id`.
function loadStep1(root, dirName) {
  const dir = path.join(root, 'chain', dirName);
  const files = fs
    .readdirSync(dir)
    .filter((f) => /^step1-sources(-part\d+)?\.json$/.test(f))
    .sort((a, b) => {
      const na = Number(a.match(/part(\d+)/)?.[1] ?? 1);
      const nb = Number(b.match(/part(\d+)/)?.[1] ?? 1);
      return na - nb;
    });

  const parts = [];
  const sources = new Map();
  for (const file of files) {
    const doc = readJson(path.join(dir, file));
    parts.push({
      path: `chain/${dirName}/${file}`,
      part: doc.part ?? 1,
      produced_at: doc.produced_at ?? null,
    });
    for (const src of doc.sources ?? []) {
      if (!src?.id) throw new DataError(`source sans id : chain/${dirName}/${file}`);
      if (!sources.has(src.id)) sources.set(src.id, src);
    }
  }

  const head = readJson(path.join(dir, 'step1-sources.json'));
  return {
    doc: head,
    parts,
    sources: [...sources.values()].sort((a, b) => a.id.localeCompare(b.id)),
  };
}

function buildState(step2, step3, dirName) {
  if (step3) {
    return {
      reached: step3.state ?? null,
      ceiling: step3.state_ceiling_reached === true ? (step3.state ?? null) : (step2?.ceiling ?? null),
      declared_in: `chain/${dirName}/step3-dossier.json`,
      basis:
        step2?.identifiers?.consequence ??
        'état déclaré par le dossier pays (maillon 3) ; voir le dossier pour les preuves',
    };
  }
  if (step2) {
    return {
      reached: null,
      ceiling: step2.ceiling ?? null,
      declared_in: `chain/${dirName}/step2-sources-validees.json`,
      basis: 'aucun dossier pays : le maillon 3 n’est pas exécuté, aucun état n’est atteint',
    };
  }
  return {
    reached: null,
    ceiling: null,
    declared_in: null,
    basis:
      'chaîne arrêtée au maillon 1 : sources découvertes, aucun re-test contradictoire, aucun dossier',
  };
}

function buildJurisdiction(root, dirName, iso2, entitiesByIso) {
  const dir = path.join(root, 'chain', dirName);
  const step1 = loadStep1(root, dirName);
  const step2 = readJson(path.join(dir, 'step2-sources-validees.json'), { optional: true });
  const step3 = readJson(path.join(dir, 'step3-dossier.json'), { optional: true });

  const verdicts = new Map((step2?.sources ?? []).map((s) => [s.id, s]));
  const sources = step1.sources.map((s) => buildSource(s, verdicts.get(s.id)));

  const counts = { sources: sources.length, proven: 0, partial: 0, untested: 0 };
  for (const s of sources) counts[s.state] += 1;
  counts.channels = sources.filter((s) => s.channel_type).length;
  counts.entities = entitiesByIso.get(iso2)?.length ?? 0;
  counts.claims = Array.isArray(step3?.claims) ? step3.claims.length : null;

  const steps = ['step1'];
  if (step2) steps.push('step2');
  if (step3) steps.push('step3');

  return {
    iso2,
    iso3: step1.doc.iso3 ?? null,
    name: step1.doc.country ?? null,
    operator: pickOperator(sources),
    stage: {
      reached: steps[steps.length - 1],
      steps,
      complete: steps.length === 3,
    },
    state: buildState(step2, step3, dirName),
    counts,
    identifiers: compactIdentifiers(step1.doc.identifiers),
    open_data_verdict: step2?.open_data_verdict ?? step1.doc.open_data_verdict ?? null,
    provenance: {
      chain: `chain/${dirName}/`,
      step1: {
        parts: step1.parts,
        produced_at: step1.doc.produced_at ?? null,
      },
      step2: step2
        ? {
            path: `chain/${dirName}/step2-sources-validees.json`,
            produced_at: step2.produced_at ?? null,
            status: step2.status_for_step3 ?? null,
          }
        : null,
      step3: step3
        ? {
            path: `chain/${dirName}/step3-dossier.json`,
            produced_at: step3.produced_at ?? null,
            status: step3.status ?? null,
          }
        : null,
    },
    sources,
  };
}

function loadEntities(root) {
  const file = path.join(root, 'services', 'registers', 'data', 'entities.json');
  const doc = readJson(file, { optional: true });
  if (!doc) return { entities: [], file: null };
  return { entities: doc.entities ?? [], file: file, document: doc };
}

/**
 * Construit le catalogue complet. `root` est la racine du dépôt ; on peut la
 * remplacer en test, mais les chemins relatifs restent ceux de la chaîne.
 */
export function buildCatalog(root) {
  const entitiesDoc = loadEntities(root);
  const entitiesByIso = new Map();
  for (const entity of entitiesDoc.entities) {
    if (!entitiesByIso.has(entity.iso2)) entitiesByIso.set(entity.iso2, []);
    entitiesByIso.get(entity.iso2).push(entity);
  }

  const dirs = chainDirs(root);
  const jurisdictions = new Map();
  for (const { dir, iso2 } of dirs) {
    jurisdictions.set(iso2, buildJurisdiction(root, dir, iso2, entitiesByIso));
  }

  const entities = new Map();
  for (const entity of entitiesDoc.entities) {
    if (!jurisdictions.has(entity.iso2)) {
      throw new DataError(
        `entité ${entity.id} : juridiction ${entity.iso2} absente de chain/ (pas de maillon 1)`,
      );
    }
    entities.set(entity.id, entity);
  }

  const files = [];
  for (const { dir } of dirs) {
    // Tous les fichiers de chaîne comptent comme preuve, y compris les parties
    // du maillon 1 découpées pour l'API GitHub.
    for (const name of fs.readdirSync(path.join(root, 'chain', dir)).sort()) {
      if (!/^(step1-sources(-part\d+)?|step2-sources-validees|step3-dossier)\.json$/.test(name)) {
        continue;
      }
      const fp = fingerprint(root, `chain/${dir}/${name}`);
      if (fp) files.push(fp);
    }
  }
  if (entitiesDoc.file) {
    files.push(fingerprint(root, 'services/registers/data/entities.json'));
  }

  return {
    built_at: new Date().toISOString(),
    root,
    jurisdictions,
    entities,
    files: files.filter(Boolean),
  };
}

export function listJurisdictions(catalog) {
  return [...catalog.jurisdictions.values()]
    .map((j) => ({
      iso2: j.iso2,
      iso3: j.iso3,
      name: j.name,
      operator: j.operator.label,
      stage: j.stage.reached,
      state: j.state.reached,
      ceiling: j.state.ceiling,
      counts: j.counts,
    }))
    .sort((a, b) => a.iso2.localeCompare(b.iso2));
}

export function jurisdictionView(jurisdiction) {
  const { sources, ...rest } = jurisdiction;
  return rest;
}

export function listEntities(catalog, iso2) {
  return [...catalog.entities.values()]
    .filter((e) => (iso2 ? e.iso2 === iso2 : true))
    .sort((a, b) => a.id.localeCompare(b.id));
}
