/**
 * Couche calcul pur du routeur : un hash entre, un nom de vue sort. Une vue
 * inconnue retombe sur la vue par défaut, jamais sur une page vide.
 */
export function parseView(hash, views, fallback) {
  const name = String(hash ?? '').replace(/^#\/?/, '');
  return views.includes(name) ? name : fallback;
}
