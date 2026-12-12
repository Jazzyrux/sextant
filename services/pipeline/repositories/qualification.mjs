/* Couche 1 — la file et les fiches sur disque. Aucune décision métier.
 *
 * Deux objets, deux formes : la file est un seul `queue.json` (un état par
 * source), et chaque fiche est un fichier à part, `fiches/<source>.json`, pour
 * qu'une qualification se relise seule. Une écriture passe par un fichier
 * temporaire puis un renommage : un arrêt au mauvais moment ne laisse jamais
 * un JSON tronqué.
 */

import fs from 'node:fs';
import path from 'node:path';

import { STATE_DIR } from '../config.mjs';

export const QUALIFICATION_DIR = path.join(STATE_DIR, 'qualification');

function slug(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fs.renameSync(temporary, file);
}

/**
 * Un magasin de qualification, lié à un dossier. Le service en utilise un seul ;
 * les tests en ouvrent un sur un dossier temporaire.
 */
export function createQualificationStore({ dir = QUALIFICATION_DIR } = {}) {
  const queueFile = path.join(dir, 'queue.json');
  const fichePath = (source) => path.join(dir, 'fiches', `${slug(source)}.json`);

  function readQueue() {
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(queueFile, 'utf8'));
    } catch {
      return { schema: 'qualification-queue/1', sources: [] };
    }
    if (!parsed || !Array.isArray(parsed.sources))
      return { schema: 'qualification-queue/1', sources: [] };
    return parsed;
  }

  function writeQueue(queue) {
    writeJsonAtomic(queueFile, {
      schema: 'qualification-queue/1',
      sources: queue.sources,
    });
    return queue;
  }

  function listEntries() {
    return readQueue().sources;
  }

  function entryFor(source) {
    const id = slug(source);
    return listEntries().find((entry) => entry.source === id) || null;
  }

  function upsertEntry(patch) {
    const id = slug(patch.source);
    if (!id) throw new Error('une entrée de file demande un identifiant de source');
    const queue = readQueue();
    const index = queue.sources.findIndex((entry) => entry.source === id);
    const previous = index >= 0 ? queue.sources[index] : null;
    const entry = {
      source: id,
      statut: patch.statut || previous?.statut || 'a-qualifier',
      ajouteLe: previous?.ajouteLe || patch.ajouteLe || null,
      changeLe: patch.changeLe || previous?.changeLe || null,
      motif: patch.motif ?? previous?.motif ?? null,
      fiche: patch.fiche ?? previous?.fiche ?? null,
      // L'ordre et sa raison disent pourquoi une source passe avant une autre.
      ordre: patch.ordre ?? previous?.ordre ?? null,
      raison: patch.raison ?? previous?.raison ?? null,
    };
    if (index >= 0) queue.sources[index] = entry;
    else queue.sources.push(entry);
    writeQueue(queue);
    return entry;
  }

  function writeFiche(fiche) {
    const id = slug(fiche.source);
    if (!id) throw new Error('une fiche demande un identifiant de source');
    writeJsonAtomic(fichePath(id), fiche);
    return fichePath(id);
  }

  function readFiche(source) {
    const file = fichePath(source);
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return null;
    }
  }

  /** Les fiches écrites, relues sur le disque : le compte ne vient pas d'ailleurs. */
  function listFiches() {
    let names = [];
    try {
      names = fs.readdirSync(path.join(dir, 'fiches')).filter((name) => name.endsWith('.json'));
    } catch {
      return [];
    }
    return names
      .sort()
      .map((name) => readFiche(name.replace(/\.json$/, '')))
      .filter(Boolean);
  }

  return {
    dir,
    queueFile,
    fichePath,
    listEntries,
    entryFor,
    upsertEntry,
    writeFiche,
    readFiche,
    listFiches,
  };
}

export const qualificationStore = createQualificationStore();
