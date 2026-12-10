/**
 * La cellule d'un agent StarNet — une seule règle.
 *
 * Cinq fichiers rangeaient un agent dans sa cellule avec quatre variantes : un
 * même `agentId` pouvait tomber dans `nova`, dans `''` ou dans `autres` selon
 * celui qui lisait. La règle vit ici, et nulle part ailleurs :
 *
 *   - vide          -> `''`   (aucun agent, aucune cellule) ;
 *   - `agent`       -> `nova` (le héros n'a pas de cellule pays) ;
 *   - `faction-…`   -> `faction-<code>` (deux segments) ;
 *   - `integration-…` -> `integration-<code>` (deux segments) ;
 *   - `night-…`     -> `nuit` ;
 *   - le reste      -> `autres`.
 *
 * Les appelants qui ont besoin d'un code ou d'un nom bâtissent leur objet
 * au-dessus de cet identifiant ; ils ne redéfinissent pas le découpage.
 */
export function cellIdOf(agentId) {
  const id = String(agentId || '');
  if (!id) return '';
  if (id === 'agent') return 'nova';
  if (id.startsWith('faction-')) return id.split('-').slice(0, 2).join('-');
  if (id.startsWith('integration-')) return id.split('-').slice(0, 2).join('-');
  if (id.startsWith('night-')) return 'nuit';
  return 'autres';
}
