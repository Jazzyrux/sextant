/**
 * Couche accès aux données du parcours nautique : l'extrait daté embarqué.
 * Aucun calcul, aucun rendu : ce fichier lit et normalise la source.
 */
import extract from '../../../../data/nautique/australia-wrecks.json';

const source = extract as any;

export const EXTRACT_RECORDS: any[] = Array.isArray(source.records) ? source.records : [];

export const EXTRACT_STATE = Object.freeze({
  mode: 'extract',
  label: 'extrait réel Wikidata daté',
  fetchedAt: typeof source.retrievedAt === 'string' ? source.retrievedAt : null,
});

export const EXTRACT_META = {
  count: EXTRACT_RECORDS.length,
  retrievedAt: typeof source.retrievedAt === 'string' ? source.retrievedAt : null,
  license: source.license ?? 'inconnue',
  source: source.source ?? 'inconnue',
};

/** Un enregistrement utilisable : un identifiant et deux coordonnées finies. */
export function isRecord(value: any): boolean {
  return (
    Boolean(value) &&
    typeof value.id === 'string' &&
    Number.isFinite(value.lat) &&
    Number.isFinite(value.lon)
  );
}
