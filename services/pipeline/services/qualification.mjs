/* Couche 3 — cas d'usage de la qualification des sources.
 *
 * L'agent remplit une fiche, la machine la vérifie, la file retient l'état.
 * Aucun modèle n'est appelé ici : le point d'entrée est le dépôt d'une fiche.
 * Le service se construit sur un magasin ; le service par défaut écrit dans
 * `.gev/pipeline/qualification`, un test ouvre le sien sur un dossier à lui.
 *
 * La file se remplit elle-même : une source du catalogue sans fiche entre à
 * son rang, avec la raison de ce rang, et reçoit sa fiche machine — dérivée de
 * ce que la source déclare, jamais devinée. Une source sans flux public entre
 * refusée, avec le motif de sa couche. Le compte de `/status` se relit sur le
 * disque, jamais sur une variable en mémoire.
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import measurements from '../../../src/worldFeeds/measurements.json' with { type: 'json' };

import { ATLAS_SOURCE_LAYERS, COUNTRY_LABELS } from '../atlas.mjs';
import {
  FICHE_FIELDS,
  STATUS_LABELS,
  buildQualificationTask,
  checkStatusChange,
  describeSchema,
  normaliseFiche,
} from '../domain/qualification.mjs';
import {
  ckanResourceEntries,
  deriveCkanFiche,
  deriveFiche,
  queueRank,
} from '../domain/qualificationDerivation.mjs';
import { cadenceFrom, ficheFromReading } from '../domain/qualificationReading.mjs';
import { qualificationStore } from '../repositories/qualification.mjs';

const now = () => new Date().toISOString();

const VERSIONED_FICHES = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'qualification.fiches',
);

/** L'instantané publié : les fiches du Pipeline, copiées dans le dépôt. */
export const SNAPSHOT_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  'data',
  'qualification',
);

function isKnown(source) {
  return ATLAS_SOURCE_LAYERS.some((layer) => layer.id === source);
}

function withLabel(entry) {
  return { ...entry, statutLabel: STATUS_LABELS[entry.statut] || entry.statut };
}

/** Les fiches versionnées du dépôt : du savoir, lu avant toute dérivation. */
export function readVersionedFiches(dir = VERSIONED_FICHES) {
  let names = [];
  try {
    names = fs.readdirSync(dir).filter((name) => name.endsWith('.json')).sort();
  } catch {
    return [];
  }
  const fiches = [];
  for (const name of names) {
    try {
      fiches.push(JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')));
    } catch {
      // Une fiche illisible ne bloque pas la file : le test du dossier la nomme.
    }
  }
  return fiches;
}

/**
 * Le catalogue, lu une seule fois : les couches du registre, les indicateurs de
 * l'atlas et les sources de l'atlas. Une source définie deux fois n'entre
 * qu'une fois, comme dans l'index de recherche.
 */
let catalogueCache = null;
export async function readCatalogue() {
  if (catalogueCache) return catalogueCache;
  const { WORLD_LAYERS, LOCAL_ENTRIES } = await import(
    '../../../src/worldFeeds/registry.mjs'
  );
  const { ATLAS_GLOBAL_LAYERS } = await import('../../../src/layers/atlas/indicators.js');
  const rows = [];
  for (const entry of [...WORLD_LAYERS, ...LOCAL_ENTRIES]) {
    rows.push({
      id: entry.id,
      label: entry.label,
      kind: 'feed',
      theme: entry.category || null,
      licence: entry.license || null,
      provider: entry.provider || null,
      unit: entry.unit || null,
      fields: entry.fields ? Object.keys(entry.fields) : null,
      access: entry.access || null,
      reason: entry.reason || null,
      ttlHours: entry.ttlHours || null,
      sourceUrl: entry.sourceUrl || entry.probe?.url || null,
    });
  }
  for (const indicator of ATLAS_GLOBAL_LAYERS) {
    rows.push({
      id: indicator.id,
      label: indicator.label,
      kind: 'indicator',
      theme: indicator.theme || null,
      licence: null,
      provider: null,
      unit: null,
      fields: null,
      access: 'live',
      reason: null,
      ttlHours: null,
    });
  }
  for (const source of ATLAS_SOURCE_LAYERS) {
    rows.push({
      id: source.id,
      label: source.label,
      kind: 'atlas-source',
      theme: source.theme || null,
      country: source.country || null,
      countryLabel: COUNTRY_LABELS[source.country] || source.country || null,
      area: source.area || null,
      licence: source.licence || null,
      provider: source.portal || source.dataset || null,
      unit: null,
      fields: source.fields ? Object.keys(source.fields) : null,
      access: 'live',
      reason: null,
      ttlHours: source.ttlHours || null,
      dataset: source.dataset || null,
      datasetUrl: source.datasetUrl || null,
    });
  }
  const byId = new Map();
  for (const row of rows) if (!byId.has(row.id)) byId.set(row.id, row);
  catalogueCache = [...byId.values()];
  return catalogueCache;
}

export function createQualificationService({
  store = qualificationStore,
  catalogue = null,
  versioned = null,
} = {}) {
  const entriesOf = async () => (catalogue ? catalogue() : readCatalogue());
  const versionedOf = () => (versioned ? versioned() : readVersionedFiches());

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

  /**
   * Remplit la file : chaque source du catalogue sans fiche entre à son rang,
   * reçoit sa fiche machine ou son motif de refus. Idempotent : une source déjà
   * dans la file garde son état et sa fiche.
   */
  async function fillQueue() {
    const rows = await entriesOf();
    const fiches = new Map(versionedOf().map((fiche) => [fiche.source, fiche]));
    const known = new Set(store.listEntries().map((entry) => entry.source));
    const added = { qualifiees: 0, aRevoir: 0, refusees: 0, dejaPresentes: 0 };
    const readAt = now();

    for (const row of rows) {
      const existing = store.entryFor(row.id);
      if (existing) {
        added.dejaPresentes += 1;
        continue;
      }
      const versionedFiche = fiches.get(row.id);
      if (versionedFiche) {
        store.upsertEntry({
          source: row.id,
          statut: 'qualifie',
          ajouteLe: readAt,
          changeLe: readAt,
          fiche: `fiches/${row.id}.json`,
          ordre: 0,
          raison: 'fiche versionnée dans le dépôt : elle passe avant toute dérivation.',
        });
        added.qualifiees += 1;
        continue;
      }
      const { ordre, raison } = queueRank(row);
      const verdict = deriveFiche(row, { readAt });
      if (!verdict.ok) {
        store.upsertEntry({
          source: row.id,
          statut: 'refuse',
          ajouteLe: readAt,
          changeLe: readAt,
          motif: verdict.motif,
          ordre,
          raison,
        });
        added.refusees += 1;
        continue;
      }
      const checked = normaliseFiche(verdict.fiche);
      if (!checked.ok) {
        store.upsertEntry({
          source: row.id,
          statut: 'refuse',
          ajouteLe: readAt,
          changeLe: readAt,
          motif: `la fiche dérivée ne passe pas le schéma : ${checked.message}`,
          ordre,
          raison,
        });
        added.refusees += 1;
        continue;
      }
      const stored = { ...checked.fiche, deposeLe: readAt, machine: true };
      store.writeFiche(stored);
      store.upsertEntry({
        source: row.id,
        statut: stored.statut,
        ajouteLe: readAt,
        changeLe: readAt,
        fiche: `fiches/${row.id}.json`,
        ordre,
        raison,
      });
      if (stored.statut === 'qualifie') added.qualifiees += 1;
      else added.aRevoir += 1;
    }
    return { ok: true, ...added, total: store.listEntries().length };
  }

  /** La file, remplie puis triée par rang : l'ordre se lit dans l'entrée. */
  async function queue() {
    await fillQueue();
    const sources = store
      .listEntries()
      .map(withLabel)
      .sort((left, right) => {
        const rank = (left.ordre ?? 9) - (right.ordre ?? 9);
        if (rank !== 0) return rank;
        return left.source < right.source ? -1 : left.source > right.source ? 1 : 0;
      });
    return { ok: true, schema: 'qualification-queue/1', sources };
  }

  /**
   * Lit un flux une seule fois, sous un plafond d'octets, et garde la preuve.
   * La fonction ne relit jamais : l'appelant vérifie qu'aucune lecture existe.
   */
  async function readOnce(
    url,
    { fetchImpl = globalThis.fetch, capBytes = 2_000_000, timeoutMs = 20_000 } = {},
  ) {
    const response = await fetchImpl(url, {
      headers: {
        Accept: '*/*',
        'User-Agent': 'Sextant pipeline qualification',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const chunks = [];
    let received = 0;
    let truncated = false;
    if (response.body?.getReader) {
      const reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.length;
        if (received <= capBytes) chunks.push(Buffer.from(value));
        else {
          truncated = true;
          break;
        }
      }
      try {
        await reader.cancel();
      } catch {
        // Le flux est déjà fini ou coupé : la preuve reste ce qui a été reçu.
      }
    }
    const body = Buffer.concat(chunks).subarray(0, capBytes);
    const text = body.toString('utf8');
    return {
      url,
      http: response.status,
      octets: received,
      tronque: truncated,
      contentType: response.headers.get('content-type'),
      echantillon: text.slice(0, 1800),
      cadence: cadenceFrom({
        cacheControl: response.headers.get('cache-control'),
        expires: response.headers.get('expires'),
        lastModified: response.headers.get('last-modified'),
      }),
    };
  }

  /** La preuve enregistrée pour un flux sous clé : la mesure du dépôt, datée. */
  function recordedLecture(entry) {
    const measured = measurements.layers?.[entry.id];
    const probe = measured?.probe;
    if (!probe?.url) return null;
    return {
      url: probe.url,
      http: Number(probe.http) || 0,
      octets: Number(probe.bytes) || 0,
      tronque: false,
      contentType: null,
      echantillon: String(probe.body || '').slice(0, 1800),
      cadence: null,
      luLe: measurements.measuredAt || null,
    };
  }

  /**
   * Tranche les fiches ouvertes : une lecture par flux, datée, avec sa preuve.
   * Un flux sous clé n'est pas relu : sa fiche garde la mesure du dépôt et dit
   * la clé manquante. Un flux mort est refusé avec son code et sa date.
   */
  async function readOpen({ fetchImpl, capBytes, timeoutMs, only = null, readings = null } = {}) {
    const rows = await entriesOf();
    const byId = new Map(rows.map((row) => [row.id, row]));
    const targets = store
      .listEntries()
      .filter((entry) => entry.statut === 'a-revoir')
      .filter((entry) => !only || only.includes(entry.source));
    const result = { ok: true, lues: 0, refusees: 0, conservees: 0, ignorees: 0, details: [] };
    for (const entry of targets) {
      const row = byId.get(entry.source);
      if (!row) {
        result.ignorees += 1;
        continue;
      }
      if (row.access === 'key') {
        const lecture = recordedLecture(row);
        const motif = `${row.reason || 'le flux exige une clé'} Mesure du ${
          lecture?.luLe || 'dépôt'
        } : HTTP ${lecture?.http ?? 'inconnu'}, aucune tentative répétée.`;
        const existingFiche = store.readFiche(row.id);
        const draft = deriveFiche(row, { readAt: now() });
        const fiche = existingFiche?.forme ? existingFiche : draft.ok ? draft.fiche : {};
        store.writeFiche({
          source: row.id,
          ...fiche,
          statut: 'a-revoir',
          lecture: lecture
            ? {
                url: lecture.url,
                luLe: lecture.luLe,
                http: lecture.http,
                octets: lecture.octets,
                echantillon: lecture.echantillon,
                contentType: null,
                tronque: false,
                cadence: null,
              }
            : fiche.lecture || null,
          aArbitrer: [
            { champ: 'forme', motif },
            { champ: 'granularite.echelle', motif },
            { champ: 'rendus', motif },
          ],
        });
        store.upsertEntry({ source: row.id, statut: 'a-revoir', changeLe: now(), motif });
        result.conservees += 1;
        result.details.push({ source: row.id, issue: 'sous-cle', motif });
        continue;
      }
      if (row.access !== 'live' || !row.sourceUrl) {
        result.ignorees += 1;
        continue;
      }
      const previous = store.readFiche(row.id);
      if (previous?.lecture?.luLe) {
        result.ignorees += 1;
        continue;
      }
      const readAt = now();
      let lecture = readings?.[row.id] || null;
      try {
        if (!lecture) lecture = await readOnce(row.sourceUrl, { fetchImpl, capBytes, timeoutMs });
      } catch (error) {
        const motif = `la lecture a échoué le ${readAt} : ${String(error?.message || error).slice(0, 160)}.`;
        store.upsertEntry({ source: row.id, statut: 'refuse', changeLe: readAt, motif });
        result.refusees += 1;
        result.details.push({ source: row.id, issue: 'echec', motif });
        continue;
      }
      result.lues += 1;
      if (lecture.http >= 400) {
        const motif = `le flux répond ${lecture.http} le ${readAt} : le flux est mort ou a changé d’adresse (${lecture.octets} octets reçus).`;
        store.upsertEntry({ source: row.id, statut: 'refuse', changeLe: readAt, motif });
        result.refusees += 1;
        result.details.push({ source: row.id, issue: 'mort', motif, http: lecture.http });
        continue;
      }
      const verdict = ficheFromReading(row, {
        readAt,
        lecture,
        cadence: lecture.cadence,
      });
      const checked = normaliseFiche(verdict.fiche);
      if (!checked.ok) {
        const motif = `la fiche lue ne passe pas le schéma : ${checked.message}`;
        store.upsertEntry({ source: row.id, statut: 'refuse', changeLe: readAt, motif });
        result.refusees += 1;
        result.details.push({ source: row.id, issue: 'schema', motif });
        continue;
      }
      const stored = { ...checked.fiche, deposeLe: readAt, machine: true };
      store.writeFiche(stored);
      store.upsertEntry({
        source: row.id,
        statut: stored.statut,
        changeLe: readAt,
        motif: null,
        fiche: `fiches/${row.id}.json`,
      });
      result.details.push({
        source: row.id,
        issue: stored.statut,
        forme: stored.forme,
        http: lecture.http,
        octets: lecture.octets,
      });
    }
    return result;
  }

  /**
   * Le compte honnête : chaque chiffre est relu sur le disque — la file et les
   * fiches — jamais tenu en mémoire.
   */
  function status() {
    const entries = store.listEntries();
    const fiches = new Map();
    for (const fiche of versionedOf()) fiches.set(fiche.source, fiche);
    for (const fiche of store.listFiches()) fiches.set(fiche.source, fiche);
    const count = (statut) => entries.filter((entry) => entry.statut === statut).length;
    const refusees = entries
      .filter((entry) => entry.statut === 'refuse')
      .map((entry) => ({ source: entry.source, motif: entry.motif || null }));
    const aArbitrer = [...fiches.values()].filter(
      (fiche) => Array.isArray(fiche.aArbitrer) && fiche.aArbitrer.length,
    );
    const arbitrages = entries
      .filter((entry) => entry.statut === 'a-revoir')
      .map((entry) => {
        const fiche = fiches.get(entry.source);
        return {
          source: entry.source,
          motif:
            entry.motif ||
            fiche?.aArbitrer?.[0]?.motif ||
            'le motif manque : la fiche n’a pas été relue.',
        };
      });
    return {
      ok: true,
      schema: 'qualification-status/1',
      generatedAt: now(),
      fiches: fiches.size,
      qualifiees: count('qualifie'),
      aRevoir: count('a-revoir'),
      aQualifier: count('a-qualifier'),
      refusees: count('refuse'),
      enFile: count('a-qualifier') + count('a-revoir'),
      total: entries.length,
      aArbitrer: aArbitrer.length,
      arbitrages,
      refus: refusees,
    };
  }

  /**
   * Publie l'instantané : une copie conforme des fiches, plus un index qui porte
   * le compte, les rangs et l'empreinte de chaque fiche. Un seul écrivain : le
   * Pipeline. Le fichier écrit est exactement celui que le magasin relit.
   */
  function exportSnapshot({ dir = SNAPSHOT_DIR } = {}) {
    const fiches = new Map();
    for (const fiche of versionedOf()) fiches.set(fiche.source, fiche);
    for (const fiche of store.listFiches()) fiches.set(fiche.source, fiche);
    const entries = store.listEntries().map(withLabel);
    fs.mkdirSync(dir, { recursive: true });

    const written = new Set();
    const rows = entries
      .map((entry) => {
        const fiche = fiches.get(entry.source) || null;
        let sha256 = null;
        if (fiche) {
          const text = `${JSON.stringify(fiche, null, 2)}\n`;
          const file = path.join(dir, `${entry.source}.json`);
          fs.writeFileSync(file, text, 'utf8');
          written.add(`${entry.source}.json`);
          sha256 = createHash('sha256').update(text).digest('hex');
        }
        return {
          source: entry.source,
          statut: entry.statut,
          ordre: entry.ordre ?? null,
          raison: entry.raison || null,
          motif: entry.motif || null,
          fiche: Boolean(fiche),
          sha256,
        };
      })
      .sort((left, right) => (left.source < right.source ? -1 : left.source > right.source ? 1 : 0));

    // Un fichier resté d'une source disparue ne survit pas à l'instantané.
    for (const name of fs.readdirSync(dir)) {
      if (name.endsWith('.json') && name !== 'index.json' && !written.has(name))
        fs.rmSync(path.join(dir, name));
    }

    const index = {
      version: 'qualification-snapshot/1',
      generatedAt: now(),
      compte: {
        sources: rows.length,
        fiches: rows.filter((row) => row.fiche).length,
        qualifiees: rows.filter((row) => row.statut === 'qualifie').length,
        aRevoir: rows.filter((row) => row.statut === 'a-revoir').length,
        refusees: rows.filter((row) => row.statut === 'refuse').length,
      },
      rangs: rows.reduce((counts, row) => {
        const key = String(row.ordre ?? 'sans-rang');
        counts[key] = (counts[key] || 0) + 1;
        return counts;
      }, {}),
      sources: rows,
    };
    fs.writeFileSync(
      path.join(dir, 'index.json'),
      `${JSON.stringify(index, null, 2)}\n`,
      'utf8',
    );
    return { ok: true, dir, compte: index.compte };
  }

  /** La file, les sources branchées et les champs, en une lecture. */
  async function overview() {
    const filled = await queue();
    const entries = filled.sources;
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
      status: status(),
      queue: entries,
      sources: knownSources().map((source) => ({
        ...source,
        dansLaFile: queued.has(source.source),
      })),
      champs: [...FICHE_FIELDS],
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
    const fiche =
      (id ? store.readFiche(id) : null) ||
      versionedOf().find((candidate) => candidate.source === id) ||
      null;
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

  /**
   * Un jeu CKAN : chaque ressource devient sa propre entrée, avec son format et
   * son URL. Une seule famille `ckan`, quel que soit le portail.
   */
  function ckanPackage(pkg, { portal } = {}) {
    const entries = ckanResourceEntries(pkg, { portal });
    if (!entries.length)
      return {
        ok: false,
        status: 422,
        code: 'CKAN_SANS_RESSOURCE',
        message: 'ce jeu ne publie aucune ressource : il n’y a pas de source à qualifier.',
      };
    const readAt = now();
    const added = [];
    for (const entry of entries) {
      const existing = store.entryFor(entry.id);
      if (existing) {
        added.push({ source: entry.id, dejaPresente: true, statut: existing.statut });
        continue;
      }
      const verdict = deriveCkanFiche(entry, { readAt });
      const checked = normaliseFiche(verdict.fiche);
      if (!checked.ok) {
        added.push({ source: entry.id, ok: false, message: checked.message });
        continue;
      }
      const stored = { ...checked.fiche, deposeLe: readAt, machine: true };
      store.writeFiche(stored);
      store.upsertEntry({
        source: entry.id,
        statut: stored.statut,
        ajouteLe: readAt,
        changeLe: readAt,
        fiche: `fiches/${entry.id}.json`,
        ordre: 6,
        raison: `ressource CKAN du portail ${portal} : elle entre après les sources du catalogue, avec son format et son URL.`,
      });
      added.push({ source: entry.id, ok: true, statut: stored.statut, format: entry.format });
    }
    return { ok: true, schema: 'qualification-ckan/1', portail: portal, ressources: added };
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
    fillQueue,
    readOpen,
    exportSnapshot,
    status,
    enqueue,
    submitFiche,
    changeStatus,
    ficheFor,
    ckanPackage,
    task,
  };
}

export const qualificationService = createQualificationService();

export function qualificationSchema() {
  return { ok: true, ...describeSchema() };
}
