/**
 * La pagination de l'atlas — une seule implémentation.
 *
 * Une couche qui publie plus que son plafond de dessin lit la source page par
 * page, jusqu'à la dernière page. Le plafond ne coupe plus la lecture : il
 * coupe seulement le dessin. Le relevé garde alors trois nombres distincts :
 * `lu` (lignes lues), `publie` (total annoncé par la source, s'il est connu)
 * et `plafondDessin` (points que la carte dessine). Un compte tronqué ne se
 * lit jamais comme complet.
 *
 * `fetchPage(page, size)` est la seule chose que chaque forme fournit : un
 * WFS avec `STARTINDEX`, un fichier par page, une API tabulaire. La boucle,
 * l'arrêt et les comptes sont ici, jamais recopiés.
 */

/** Lit toutes les pages jusqu'à la dernière ; s'arrête sur une page incomplète. */
export async function readPaged({
  fetchPage,
  pageSize = 1000,
  maxPages = 40,
  onPage = null,
} = {}) {
  if (typeof fetchPage !== 'function')
    throw new TypeError('readPaged : fetchPage manquant');
  const size = Math.max(1, Number(pageSize) || 1000);
  const cap = Math.max(1, Number(maxPages) || 40);
  const features = [];
  let pages = 0;
  let published = null;
  for (let page = 0; page < cap; page += 1) {
    const batch = await fetchPage(page, size);
    const rows = Array.isArray(batch)
      ? batch
      : Array.isArray(batch?.features)
        ? batch.features
        : [];
    pages += 1;
    if (Number.isFinite(batch?.published)) published = Number(batch.published);
    features.push(...rows);
    if (typeof onPage === 'function')
      onPage({ page, rows: rows.length, features: features.length, published });
    if (rows.length < size) break;
  }
  return {
    features,
    pages,
    published: Number.isFinite(published) ? published : features.length,
  };
}
