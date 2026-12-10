/* Couche 4 — gestes d'interface communs aux deux pages du pipeline. */

const numberFormat = new Intl.NumberFormat('fr-FR');

/** Nombre lisible, ou un tiret cadratin quand la valeur n'est pas un nombre. */
export function count(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numberFormat.format(numeric) : '—';
}

/** Message court, effacé après 4,2 s ; le suivant remplace le précédent. */
export function toast(message, bad = false) {
  const node = document.querySelector('#toast');
  node.textContent = message;
  node.classList.toggle('bad', bad);
  node.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => node.classList.remove('show'), 4200);
}
