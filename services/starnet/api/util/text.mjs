/**
 * Texte — couche 2 : entrée, sortie, aucun effet.
 */

export function tail(value, max = 4_000) {
  const text = String(value || '').trim();
  return text.length > max ? `…${text.slice(-max)}` : text;
}
