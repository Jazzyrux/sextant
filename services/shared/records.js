/**
 * Enregistrements — la lecture commune des charges utiles JSON.
 *
 * Le pipeline (recensement CKAN) et le silo StarNet (intégration pays) lisent
 * des réponses de portails : CKAN renvoie `result.records`, un export GeoJSON
 * `features`, un export tabulaire `rows`. Une seule version de la règle ici :
 * les deux lecteurs doivent reconnaître les mêmes formes, sinon une même
 * réponse est lue d'un côté et vide de l'autre.
 *
 * La forme retenue est l'union : `rows` est lu comme les autres. Aucun cas
 * déjà géré n'est perdu.
 */

/**
 * Les lignes d'une charge utile JSON, ou un tableau vide.
 * Un tableau est rendu tel quel.
 */
export function extractRecords(payload) {
  if (Array.isArray(payload)) return payload;
  for (const candidate of [
    payload?.data,
    payload?.results,
    payload?.records,
    payload?.rows,
    payload?.result?.records,
    payload?.result?.results,
    payload?.result?.data,
    payload?.features,
  ]) {
    if (Array.isArray(candidate)) return candidate;
  }
  return [];
}
