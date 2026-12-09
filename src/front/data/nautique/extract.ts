/**
 * Couche accès aux données du parcours nautique : l'extrait daté embarqué.
 * Aucun calcul, aucun rendu : ce fichier lit la source et la passe au module
 * pur `mechanics/nautique/records.mjs`.
 */
import extract from '../../../../data/nautique/australia-wrecks.json';
import { recordsOf } from '@/mechanics/nautique/records.mjs';

const source = extract as any;

export const EXTRACT_RECORDS: any[] = recordsOf(source);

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
