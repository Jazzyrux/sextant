/**
 * Sources et états de preuve.
 *
 * Rien n'est inventé ici : chaque objet vient d'un fichier versionné dans
 * `chain/<ISO>/`. Les états d'une source — trois valeurs, jamais un booléen :
 *   proven   — re-testée au maillon 2, verdict `confirme` ou `corrige`, `usable: true`
 *   partial  — mesurée une fois (maillon 1) sans re-test contradictoire,
 *              ou re-testée puis écartée (`usable: false`)
 *   untested — aucune preuve exploitable : sonde non atteinte, ou verdict `unverifiable`
 */

import fs from 'node:fs';

/** Levée quand un fichier de chaîne est illisible ou n'est pas du JSON. */
export class DataError extends Error {}

export function readJson(file, { optional = false } = {}) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT' && optional) return null;
    throw new DataError(`lecture impossible : ${file} (${err.code ?? err.message})`);
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new DataError(`JSON invalide : ${file} (${err.message})`);
  }
}

function evidenceState(step1Source, step2Source) {
  if (!step2Source) {
    return step1Source.verification === 'verified' ? 'partial' : 'untested';
  }
  if (step2Source.verdict === 'unverifiable') return 'untested';
  // `proven` exige les trois : un verdict de re-test, un verdict exploitable et
  // `usable: true`. Le contrat des chaînes donne aussi des entrées sans champ
  // `usable` : elles restent `partial`, jamais promues par absence de valeur.
  if (step2Source.usable !== true) return 'partial';
  if (step2Source.verdict !== 'confirme' && step2Source.verdict !== 'corrige') return 'partial';
  return 'proven';
}

export function buildSource(step1Source, step2Source) {
  const state = evidenceState(step1Source, step2Source);
  // Le contrat de chaîne promet `retested_at`/`retest_http_code` ; le fichier
  // réel porte `at`/`http`. On accepte les deux noms.
  const retestHttp =
    step2Source == null ? null : (step2Source.retest_http_code ?? step2Source.http ?? null);
  const retestedAt = step2Source == null ? null : (step2Source.retested_at ?? step2Source.at ?? null);

  return {
    id: step1Source.id,
    name: step1Source.name ?? null,
    operator: step1Source.operator ?? null,
    channel_type: step1Source.channel_type ?? null,
    url: step1Source.url ?? null,
    access: step1Source.access ?? null,
    contains: step1Source.contains ?? null,
    per_company_data: step1Source.per_company_data ?? null,
    licence: {
      name: step1Source.licence?.name ?? null,
      url: step1Source.licence?.url ?? null,
      reuse: step1Source.licence?.reuse ?? 'unknown',
    },
    checked_at: step1Source.checked_at ?? null,
    http_code: step1Source.http_code ?? null,
    verification: step1Source.verification ?? null,
    verification_reason: step1Source.verification_reason ?? null,
    evidence: step1Source.evidence ?? null,
    discovered_by: step1Source.discovered_by ?? null,

    state,
    verdict: step2Source?.verdict ?? null,
    retested_at: retestedAt,
    retest_http_code: retestHttp,
    usable: step2Source == null ? null : step2Source.usable === true,
    absence_proof: state === 'proven' && retestHttp === 0,
    state_note:
      step2Source?.limite ??
      step2Source?.motif ??
      step2Source?.raison ??
      step1Source.verification_reason ??
      null,
    corrections: step2Source?.corrige ?? null,
  };
}

export function compactIdentifiers(identifiers) {
  if (!identifiers || typeof identifiers !== 'object') return {};
  const out = {};
  for (const [scheme, value] of Object.entries(identifiers)) {
    if (!value || typeof value !== 'object') continue;
    out[scheme] = {
      name: value.name ?? null,
      issuer: value.issuer ?? null,
      legal_basis: value.legal_basis ?? null,
      format_specified: value.format_specified ?? null,
      format_observed: value.format_observed ?? null,
      check_digit: value.check_digit ?? 'unknown',
      check_digit_note: value.check_digit_note ?? null,
    };
  }
  return out;
}

export function pickOperator(sources) {
  const preferred =
    sources.find((s) => s.channel_type === 'portail_institutionnel' && s.operator) ??
    sources.find((s) => s.operator);
  if (!preferred) return { label: null, source_id: null };
  return { label: preferred.operator, source_id: preferred.id };
}
