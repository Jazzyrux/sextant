/**
 * La pagination de l'atlas — une seule implémentation.
 *
 * Une couche lit la source page par page, jusqu'à la dernière page. Aucune
 * page n'est « la première qui suffit » : si la boucle atteint son plafond de
 * pages alors que la dernière page était pleine, la lecture échoue au lieu de
 * rendre un total partiel. Le relevé garde `lu` (lignes lues) et `publie`
 * (total annoncé par la source, s'il est connu).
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
  requireComplete = true,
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
    if (page === cap - 1 && requireComplete)
      throw new Error(
        `lecture interrompue : ${cap} pages de ${size} lignes, la source peut en avoir d’autres`,
      );
  }
  return {
    features,
    pages,
    published: Number.isFinite(published) ? published : features.length,
  };
}
