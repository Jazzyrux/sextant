/* Couche 3 — cas d'usage de la qualification des sources.
 *
 * L'agent remplit une fiche, la machine la vérifie, la file retient l'état.
 * Aucun modèle n'est appelé ici : le point d'entrée est le dépôt d'une fiche.
 * Le service se construit sur un magasin ; le service par défaut écrit dans
 * `.gev/pipeline/qualification`, un test ouvre le sien sur un dossier à lui.
 */

import { ATLAS_SOURCE_LAYERS, COUNTRY_LABELS } from '../atlas.mjs';
import {
  FICHE_FIELDS,
  STATUS_LABELS,
  buildQualificationTask,
  checkStatusChange,
  describeSchema,
  normaliseFiche,
} from '../domain/qualification.mjs';
import { qualificationStore } from '../repositories/qualification.mjs';

const now = () => new Date().toISOString();

function isKnown(source) {
  return ATLAS_SOURCE_LAYERS.some((layer) => layer.id === source);
}

function withLabel(entry) {
  return { ...entry, statutLabel: STATUS_LABELS[entry.statut] || entry.statut };
}

export function createQualificationService({ store = qualificationStore } = {}) {
  /** Les sources déjà branchées, telles que l'atlas les déclare. */
  function knownSources() {
    return ATLAS_SOURCE_LAYERS.map((layer) => ({
      source: layer.id,
      label: layer.label,
      country: layer.country,
      countryLabel: COUNTRY_LABELS[layer.country] || layer.country,
      area: layer.area || null,
      theme: layer.theme || null,
      dataset: layer.dataset || null,
      datasetUrl: layer.datasetUrl || null,
      licence: layer.licence || null,
    }));
  }

  /** La file, les sources branchées et les champs, en une lecture. */
  function overview() {
    const entries = store.listEntries().map(withLabel);
    const counts = Object.fromEntries(
      Object.keys(STATUS_LABELS).map((statut) => [
        statut,
        entries.filter((entry) => entry.statut === statut).length,
      ]),
    );
    const queued = new Set(entries.map((entry) => entry.source));
    return {
      ok: true,
      schema: 'qualification-overview/1',
      generatedAt: now(),
      counts,
      queue: entries,
      sources: knownSources().map((source) => ({
        ...source,
        dansLaFile: queued.has(source.source),
      })),
      champs: [...FICHE_FIELDS],
    };
  }

  function queue() {
    return {
      ok: true,
      schema: 'qualification-queue/1',
      sources: store.listEntries().map(withLabel),
    };
  }

  /**
   * Fait entrer une source dans la file, à l'état « à qualifier ». Une source
   * déjà présente garde son état : réenfiler ne remet pas une fiche qualifiée à
   * zéro.
   */
  function enqueue({ source } = {}) {
    const id = String(source || '').trim();
    if (!id)
      return { ok: false, status: 400, message: 'il faut un identifiant de source.' };
    const existing = store.entryFor(id);
    if (existing) {
      return {
        ok: true,
        dejaPresente: true,
        source: existing.source,
        entree: withLabel(existing),
        connue: isKnown(existing.source),
      };
    }
    const nowIso = now();
    const entry = store.upsertEntry({
      source: id,
      statut: 'a-qualifier',
      ajouteLe: nowIso,
      changeLe: nowIso,
    });
    return {
      ok: true,
      dejaPresente: false,
      source: entry.source,
      entree: withLabel(entry),
      connue: isKnown(entry.source),
    };
  }

  /**
   * Dépose une fiche : la seule porte d'entrée de la qualification. Une fiche
   * refusée ne touche ni la file ni le disque.
   */
  function submitFiche(body) {
    const verdict = normaliseFiche(body);
    if (!verdict.ok) {
      return {
        ok: false,
        status: 422,
        code: 'QUALIFICATION_INVALIDE',
        message: verdict.message,
        errors: verdict.errors,
      };
    }
    const fiche = verdict.fiche;
    const existing = store.entryFor(fiche.source);
    const nowIso = now();
    const stored = {
      ...fiche,
      statut: 'qualifie',
      connue: isKnown(fiche.source),
      deposeLe: nowIso,
    };
    const file = store.writeFiche(stored);
    const entry = store.upsertEntry({
      source: fiche.source,
      statut: 'qualifie',
      ajouteLe: existing?.ajouteLe || nowIso,
      changeLe: nowIso,
      motif: null,
      fiche: `fiches/${fiche.source}.json`,
    });
    return {
      ok: true,
      source: fiche.source,
      fichier: file,
      entree: withLabel(entry),
      fiche: stored,
    };
  }

  /** Change l'état d'une source : à revoir, refusée, ou à requalifier. */
  function changeStatus({ source, statut, motif } = {}) {
    const id = String(source || '').trim();
    const entry = id ? store.entryFor(id) : null;
    if (!entry)
      return {
        ok: false,
        status: 404,
        code: 'SOURCE_ABSENTE',
        message: 'cette source n’est pas dans la file : ajoutez-la d’abord.',
      };
    const verdict = checkStatusChange(statut);
    if (!verdict.ok)
      return { ok: false, status: 409, code: 'STATUT_REFUSE', message: verdict.message };
    const reason = typeof motif === 'string' && motif.trim() ? motif.trim() : null;
    const nowIso = now();
    const updated = store.upsertEntry({
      source: entry.source,
      statut: verdict.statut,
      changeLe: nowIso,
      motif: reason,
    });
    const fiche = store.readFiche(entry.source);
    if (fiche) {
      store.writeFiche({
        ...fiche,
        statut: verdict.statut,
        deposeLe: fiche.deposeLe || null,
        changeLe: nowIso,
        motif: reason,
      });
    }
    return { ok: true, entree: withLabel(updated), fiche };
  }

  function ficheFor(source) {
    const id = String(source || '').trim();
    const entry = id ? store.entryFor(id) : null;
    const fiche = id ? store.readFiche(id) : null;
    if (!entry && !fiche)
      return {
        ok: false,
        status: 404,
        code: 'SOURCE_ABSENTE',
        message: 'ni fiche ni entrée de file pour cette source.',
      };
    return {
      ok: true,
      source: id,
      entree: entry ? withLabel(entry) : null,
      fiche,
    };
  }

  /** Le contrat d'entrée de l'IA : une source, découpée en sous-tâches au besoin. */
  function task({ source, parties, maxPartiesParTache } = {}) {
    const known = isKnown(String(source || '').trim());
    const verdict = buildQualificationTask({
      source,
      parties,
      maxPartiesParTache,
    });
    if (!verdict.ok)
      return { ok: false, status: 400, code: 'TACHE_REFUSEE', message: verdict.message };
    return { ok: true, connue: known, ...verdict.task, schemaFiche: describeSchema() };
  }

  return {
    store,
    knownSources,
    overview,
    queue,
    enqueue,
    submitFiche,
    changeStatus,
    ficheFor,
    task,
  };
}

export const qualificationService = createQualificationService();

export function qualificationSchema() {
  return { ok: true, ...describeSchema() };
}
