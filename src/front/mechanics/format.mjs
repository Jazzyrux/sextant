/**
 * Couche calcul pur : aucune donnée n'est inventée ici. Une date illisible
 * s'écrit « inconnu », une valeur absente aussi. Aucun rendu, aucun accès.
 */

export const VERDICT_LABELS = {
  // Never "lien établi": the only linked case comes from the fixture.
  lie: 'lien par fixture — non prouvé',
  'non-lie': 'lien exclu',
  inconnu: 'inconnu',
  'navire-inconnu': 'navire inconnu',
  'hors-domaine': 'hors périmètre',
  compte: 'comptage de l’extrait',
  constat: 'constat daté',
};

export const ACCESS_LABELS = {
  public: 'oui',
  restreint: 'non',
  inconnu: 'inconnu',
};

export function formatDate(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  // Une date de registre sans heure s'affiche sans heure : pas de « 00:00 » inventé.
  const hasTime = /T\d{2}:\d{2}/.test(String(value));
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      dateStyle: 'long',
      ...(hasTime ? { timeStyle: 'short' } : {}),
      timeZone: 'UTC',
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

export function safeHref(value) {
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

export function isFixtureClaim(claim) {
  if (!claim) return false;
  // State alone is not proof: a real source can also lack a date.
  const source = claim.source || {};
  return /fixture/i.test(String(source.name ?? '')) || /fixture/i.test(String(source.license ?? ''));
}

export function stateVariant(value) {
  const v = String(value ?? '').toLowerCase();
  if (v === 'terminee') return 'default';
  if (v === 'a_revoir') return 'outline';
  if (v === 'bloquee' || v === 'abandonnee') return 'destructive';
  return 'secondary';
}

/** Une cible tactile de 44 px pour tout lien de texte. */
export const TARGET = 'front-target inline-flex items-center gap-1';
