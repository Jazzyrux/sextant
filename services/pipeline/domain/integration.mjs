/* Règles pures de la file d'intégration. Aucune entrée/sortie, aucune horloge.
 *
 * Un travail est une source qualifiée qui doit devenir une couche servant des
 * données. Cinq états, et aucune sortie de « en cours » sans un résultat écrit :
 * c'est la règle qui empêche un travail de disparaître entre deux exécutions.
 *
 * Le bail dit qui lit, et jusqu'à quand. Il se périme : une exécution tuée au
 * milieu d'une lecture laisse le travail reprenable, jamais perdu.
 */

/** Les cinq états d'un travail, dans l'ordre de sa vie. */
export const JOB_STATES = Object.freeze([
  'en-attente',
  'en-cours',
  'lu',
  'refuse',
  'echec',
]);

export const JOB_LABELS = Object.freeze({
  'en-attente': 'en attente',
  'en-cours': 'en cours',
  lu: 'lu',
  refuse: 'refusé',
  echec: 'en échec',
});

/** Un travail lu ne se rejoue pas : la couche sert déjà sa lecture. */
export const TERMINAL_STATES = Object.freeze(['lu']);

/** Les états qu'une relance peut ramener « en attente ». */
export const RETRYABLE_STATES = Object.freeze(['echec', 'refuse']);

/** Le bail par défaut d'une lecture : au-delà, une autre exécution reprend. */
export const DEFAULT_LEASE_MS = 15 * 60 * 1000;

const SOURCE_ID = /^[a-z0-9][a-z0-9._-]*$/;

export function slugSource(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function stateLabel(state) {
  return JOB_LABELS[state] || String(state);
}

export function isTerminal(state) {
  return TERMINAL_STATES.includes(state);
}

/** Les comptes par état, plus le total : lus sur les travaux, jamais tenus à part. */
export function countsOf(jobs) {
  const counts = { total: 0 };
  for (const state of JOB_STATES) counts[state] = 0;
  for (const job of Array.isArray(jobs) ? jobs : []) {
    counts.total += 1;
    if (Object.hasOwn(counts, job?.statut)) counts[job.statut] += 1;
  }
  return counts;
}

function isoAt(at) {
  // Une date de lecture peut être un instant en millisecondes (le relevé) ou
  // une chaîne ISO (la file) : les deux se lisent, aucune ne se suppose.
  if (typeof at === 'number' && Number.isFinite(at)) return new Date(at).toISOString();
  const value = at instanceof Date ? at.toISOString() : String(at || '');
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

/**
 * Un résultat de lecture : ce que la couche sert, et quand elle l'a lu.
 * Un compte absent n'est pas zéro : le résultat est refusé.
 */
export function checkResult(result) {
  if (!result || typeof result !== 'object')
    return { ok: false, message: 'un résultat est un objet, jamais un vide.' };
  const count = Number(result.count);
  if (!Number.isFinite(count) || count < 0)
    return { ok: false, message: 'le résultat porte le compte lu (nombre ≥ 0).' };
  const readAt = isoAt(result.readAt);
  if (!readAt)
    return { ok: false, message: 'le résultat porte sa date de lecture (ISO 8601).' };
  const file = String(result.file || '').trim();
  if (!file)
    return { ok: false, message: 'le résultat nomme le fichier de couche écrit.' };
  return { ok: true, result: { ...result, count, readAt, file } };
}

/**
 * Le travail d'une source qualifiée.
 *
 * Une fiche qualifiée suffit à créer le travail ; l'entrée du registre dit si
 * un lecteur peut la lire ici. Sans entrée, sans flux ouvert, ou avec une
 * lecture déjà publiée, le travail naît « refusé », avec son motif daté : la
 * file dit pourquoi, elle ne cache pas la source.
 */
export function jobForSource({ source, fiche = null, entry = null, at, served = false }) {
  const id = slugSource(source);
  if (!id || !SOURCE_ID.test(id))
    return {
      ok: false,
      code: 'SOURCE_INVALIDE',
      message: 'un travail demande un identifiant de source (minuscules, chiffres, . _ -).',
    };
  const when = isoAt(at);
  if (!when)
    return {
      ok: false,
      code: 'DATE_INVALIDE',
      message: 'un travail demande sa date de création.',
    };
  const base = {
    source: id,
    statut: 'en-attente',
    fiche: fiche ? `data/qualification/${id}.json` : null,
    forme: fiche?.forme || null,
    licence: fiche?.licence || entry?.license || null,
    unite: entry?.unit || null,
    lecteur: entry?.reader || null,
    url: entry?.sourceUrl || entry?.url || null,
    ajouteLe: when,
    changeLe: when,
    essais: 0,
    motif: null,
    erreur: null,
    bail: null,
    resultat: null,
  };
  const refuse = (motif) => ({
    ok: true,
    job: { ...base, statut: 'refuse', motif: `${motif} (constaté le ${when})` },
  });
  if (served)
    return refuse(
      'la couche sert déjà des données : un relevé est publié, il n’y a rien à intégrer.',
    );
  // Sans entrée connue, la file ne juge pas : le publieur dira si un lecteur
  // lit cette source ici, et son mot deviendra le motif daté du travail.
  if (!entry) return { ok: true, job: base };
  if (entry.access !== 'live')
    return refuse(
      `le catalogue déclare « ${entry.access} » : la source n’a pas de flux lisible ici.`,
    );
  if (!base.url)
    return refuse('l’entrée ne publie aucune adresse de flux : rien à lire.');
  return { ok: true, job: base };
}

/** Un travail déjà écrit ne change pas de nature : il garde sa date de création. */
export function mergeJob(previous, next) {
  return {
    ...next,
    ajouteLe: previous?.ajouteLe || next.ajouteLe,
    essais: Number(previous?.essais) || 0,
  };
}

/** L'échéance d'un bail, en millisecondes : un instant, jamais une supposition. */
export function bailExpiryMs(bail) {
  const value = bail?.expiresAt;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const parsed = Date.parse(String(value || ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Le bail d'une lecture en cours est-il encore valable ? */
export function leaseActive(bail, nowMs) {
  if (!bail) return false;
  return bailExpiryMs(bail) > nowMs;
}

export function canClaim(job, { now, leaseMs = DEFAULT_LEASE_MS } = {}) {
  const nowMs = typeof now === 'number' ? now : Date.parse(String(now));
  if (!job) return { ok: false, code: 'SOURCE_ABSENTE', message: 'travail inconnu.' };
  if (isTerminal(job.statut))
    return {
      ok: false,
      code: 'DEJA_LU',
      message: 'ce travail est lu : la couche sert déjà sa lecture, il ne se rejoue pas.',
    };
  if (job.statut !== 'en-attente' && job.statut !== 'en-cours')
    return {
      ok: false,
      code: 'STATUT_REFUSE',
      message: `un travail ${stateLabel(job.statut)} ne se lit pas : il se relance d’abord.`,
    };
  if (job.statut === 'en-cours' && leaseActive(job.bail, nowMs))
    return {
      ok: false,
      code: 'DEJA_EN_COURS',
      message: `une autre exécution lit cette source (bail tenu par ${job.bail.owner || 'un autre agent'}).`,
      bail: job.bail,
    };
  return { ok: true, leaseMs };
}

/**
 * Une transition, et sa règle. Aucun état ne change sans la pièce qui le
 * justifie : un résultat pour « lu », une erreur pour « en échec », un motif
 * pour « refusé ».
 */
export function applyEvent(job, event = {}) {
  const type = String(event.type || '');
  const at = isoAt(event.at);
  if (!at) return { ok: false, code: 'DATE_INVALIDE', message: 'une transition est datée.' };
  if (!job) return { ok: false, code: 'SOURCE_ABSENTE', message: 'travail inconnu.' };

  if (type === 'claim') {
    const verdict = canClaim(job, { now: Date.parse(at), leaseMs: event.leaseMs });
    if (!verdict.ok) return verdict;
    const leaseMs = Number(event.leaseMs) || DEFAULT_LEASE_MS;
    return {
      ok: true,
      job: {
        ...job,
        statut: 'en-cours',
        changeLe: at,
        bail: {
          owner: String(event.owner || 'pipeline'),
          at,
          expiresAt: new Date(Date.parse(at) + leaseMs).toISOString(),
        },
      },
    };
  }

  if (type === 'settle') {
    if (job.statut !== 'en-cours')
      return {
        ok: false,
        code: 'STATUT_REFUSE',
        message: `un résultat ne s’écrit que depuis « en cours » (état : ${job.statut}).`,
      };
    const verdict = checkResult(event.result);
    if (!verdict.ok)
      return { ok: false, code: 'RESULTAT_INVALIDE', message: verdict.message };
    return {
      ok: true,
      job: {
        ...job,
        statut: 'lu',
        changeLe: at,
        bail: null,
        motif: null,
        erreur: null,
        resultat: verdict.result,
        essais: (Number(job.essais) || 0) + 1,
      },
    };
  }

  if (type === 'fail') {
    if (job.statut !== 'en-cours')
      return {
        ok: false,
        code: 'STATUT_REFUSE',
        message: `un échec ne s’écrit que depuis « en cours » (état : ${job.statut}).`,
      };
    const error = String(event.error || '').trim();
    if (!error)
      return {
        ok: false,
        code: 'ERREUR_ABSENTE',
        message: 'un échec porte l’erreur réelle, jamais un vide.',
      };
    return {
      ok: true,
      job: {
        ...job,
        statut: 'echec',
        changeLe: at,
        bail: null,
        erreur: `${error.slice(0, 400)} (le ${at})`,
        essais: (Number(job.essais) || 0) + 1,
      },
    };
  }

  if (type === 'refuse') {
    if (isTerminal(job.statut))
      return { ok: false, code: 'DEJA_LU', message: 'ce travail est lu : il ne se refuse pas.' };
    const motif = String(event.motif || '').trim();
    if (!motif)
      return { ok: false, code: 'MOTIF_ABSENT', message: 'un refus porte son motif daté.' };
    return {
      ok: true,
      job: {
        ...job,
        statut: 'refuse',
        changeLe: at,
        bail: null,
        motif: `${motif.slice(0, 400)} (le ${at})`,
      },
    };
  }

  if (type === 'retry') {
    if (isTerminal(job.statut))
      return {
        ok: false,
        code: 'DEJA_LU',
        message: 'ce travail est lu : la couche sert sa lecture, il ne se relance pas.',
      };
    if (!RETRYABLE_STATES.includes(job.statut))
      return {
        ok: false,
        code: 'STATUT_REFUSE',
        message: `seul un travail en échec ou refusé se relance (état : ${job.statut}).`,
      };
    if (job.statut === 'en-cours' && leaseActive(job.bail, Date.parse(at)))
      return {
        ok: false,
        code: 'DEJA_EN_COURS',
        message: 'une autre exécution lit cette source : attendez la fin de son bail.',
      };
    return {
      ok: true,
      job: {
        ...job,
        statut: 'en-attente',
        changeLe: at,
        bail: null,
        retenteLe: at,
      },
    };
  }

  return { ok: false, code: 'EVENEMENT_INCONNU', message: `événement inconnu : ${type}.` };
}
