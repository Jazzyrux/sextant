/**
 * Calcul pur de la vue questions : le comptage hors domaine et le tri par
 * filtre. Aucun rendu, aucun React, aucun accès aux données.
 */

/** Le nombre de questions hors domaine, compté sur les données reçues. */
export function countOut(questions) {
  return (questions || []).filter((question) => question && question.scope === 'out').length;
}

/** Les questions d'un filtre : `all`, `in` (dans le domaine) ou `out`. */
export function filterQuestions(questions, filter) {
  const list = (questions || []).filter(Boolean);
  if (filter === 'all') return list;
  if (filter === 'out') return list.filter((question) => question.scope === 'out');
  return list.filter((question) => question.scope !== 'out');
}
