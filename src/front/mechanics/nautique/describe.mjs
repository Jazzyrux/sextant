/**
 * Couche calcul pur : les phrases qui disent d'où viennent les données.
 * Aucune valeur inventée : une date ou une licence absente s'écrit « inconnue ».
 */
import { formatDate } from '../format.mjs';

/** La ligne « Données : … » sous le formulaire, dans l'ordre d'origine. */
export function dataSourceLine({ mode, fetchedAt, count, license, loading, error }) {
  const date = formatDate(fetchedAt);
  const parts = [];
  if (mode === 'live') {
    parts.push(
      `Données : /api/shipwrecks en direct · ${count} enregistrements` +
        (date ? ` · relevé du ${date}` : ' · date de relevé inconnue') +
        '.',
    );
  } else {
    parts.push(
      `Données : extrait réel Wikidata` +
        (date ? ` du ${date}` : '') +
        ` · ${count} enregistrements · licence ${license ?? 'inconnue'}.`,
    );
  }
  if (loading) parts.push('Route /api/shipwrecks : chargement en cours.');
  else if (error)
    parts.push(`Route /api/shipwrecks indisponible (${error}) : l’extrait daté est utilisé.`);
  return parts.join(' ');
}

/** La ligne « Extrait : … » du pied de page. */
export function extractMetaLine({ count, retrievedAt, license, source }) {
  const date = formatDate(retrievedAt);
  return `Extrait : ${count} enregistrements · relevé du ${date ?? 'inconnu'} · licence ${license ?? 'inconnue'} · source ${source ?? 'inconnue'}.`;
}
