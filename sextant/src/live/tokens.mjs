/**
 * Allocation des jetons de `LAYER_STATE_REGISTRY` (src/data/layerState.js).
 *
 * Sextant attribue un jeton court et stable par couche : d'abord les chiffres
 * libres, puis l'espace base 36 sur deux caractères, dans l'ordre. Un jeton
 * publié ne change jamais ; ce module ne fait que proposer les suivants, dans le
 * même ordre, pour que le patch reste acceptable par `validateLayerStateAllocations`.
 */
export const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

export function nextFreeToken(occupied) {
  const used = new Set(occupied);
  for (const digit of '0123456789') {
    if (!used.has(digit)) return digit;
  }
  for (const first of ALPHABET) {
    for (const second of ALPHABET) {
      const candidate = `${first}${second}`;
      if (!used.has(candidate)) return candidate;
    }
  }
  throw new Error('Espace de jetons de couche épuisé');
}

/** Reserve tokens for `newIds`, in the order the caller wants them merged. */
export function planTokens(existingTokens, newIds) {
  const occupied = [...existingTokens];
  const plan = [];
  for (const id of newIds) {
    const token = nextFreeToken(occupied);
    occupied.push(token);
    plan.push({ id, token });
  }
  return plan;
}

/** Render the registry entries as the frozen objects Sextant uses. */
export function renderRegistryEntries(plan) {
  return plan
    .map(
      ({ id, token }) =>
        `  Object.freeze({ id: '${id}', token: '${token}', disposition: 'enabled-only' }),`,
    )
    .join('\n');
}
