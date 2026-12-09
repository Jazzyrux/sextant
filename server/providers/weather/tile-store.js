/**
 * Couche 1 — état brut. Réserve d'images PNG, bornée en entrées et en octets.
 * Le module ne juge pas la fraîcheur : il rend l'entrée telle qu'il l'a reçue.
 */
export function createTileStore({ now }) {
  const tiles = new Map();
  let tileBytes = 0;

  function remember(key, bytes) {
    if (tiles.has(key)) tileBytes -= tiles.get(key).bytes.length;
    tiles.delete(key);
    while (tiles.size >= 128 || tileBytes + bytes.length > 16 * 1024 * 1024) {
      const oldest = tiles.keys().next().value;
      tileBytes -= tiles.get(oldest).bytes.length;
      tiles.delete(oldest);
    }
    tiles.set(key, { bytes, at: now() });
    tileBytes += bytes.length;
  }

  function peek(key) {
    return tiles.get(key) || null;
  }

  function touch(key) {
    const entry = tiles.get(key);
    if (!entry) return;
    tiles.delete(key);
    tiles.set(key, entry);
  }

  return { remember, peek, touch };
}
