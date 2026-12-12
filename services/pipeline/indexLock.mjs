/**
 * Une seule écriture de l'index des relevés à la fois.
 *
 * Deux lectures lancées ensemble écrivaient chacune leur relevé, puis chacune
 * relisait l'index avant d'y ajouter sa ligne : la dernière écriture effaçait
 * les lignes de l'autre. Perdre la ligne d'un relevé présent sur le disque est
 * une donnée perdue, pas un détail d'affichage.
 *
 * La règle tient en un fichier : `.index.lock`, créé en exclusivité (`wx`) dans
 * le dossier des relevés. La lecture de l'index, la fusion des lignes et
 * l'écriture se font sous ce verrou ; il est retiré dans tous les cas. Un
 * verrou plus vieux que deux minutes est abandonné (un lecteur tué ne bloque
 * pas les suivants), et un lecteur patiente dix minutes au plus.
 *
 * L'écriture elle-même reste celle du dépôt : `ecrire`, passé par l'appelant,
 * est `ecrireReleve` — une seule version de l'écriture d'un relevé.
 */
import { open, readFile, rm, stat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

/** Un verrou plus vieux que ça est un verrou mort, pas un travail en cours. */
export const LOCK_STALE_MS = 120_000;
/** Patience maximale d'un lecteur qui attend son tour. */
export const LOCK_PATIENCE_MS = 10 * 60_000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function prendre(lockPath, deadline) {
  const handle = await open(lockPath, 'wx');
  await handle.writeFile(`${process.pid} ${new Date().toISOString()}\n`);
  return handle;
}

/**
 * Exécute `travail` en tenant le verrou du dossier. Le verrou est toujours
 * retiré : la sortie, une erreur, un refus.
 */
export async function avecVerrouIndex(dir, travail) {
  const lockPath = resolve(dir, '.index.lock');
  const deadline = Date.now() + LOCK_PATIENCE_MS;
  let handle = null;
  for (;;) {
    try {
      handle = await prendre(lockPath, deadline);
      break;
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      const info = await stat(lockPath).catch(() => null);
      if (info && Date.now() - info.mtimeMs > LOCK_STALE_MS) {
        await rm(lockPath, { force: true });
        continue;
      }
      if (Date.now() > deadline) {
        throw new Error(`verrou d'index tenu depuis ${Math.round(LOCK_PATIENCE_MS / 1000)} s : ${lockPath}`);
      }
      await sleep(40 + Math.floor(Math.random() * 80));
    }
  }
  try {
    return await travail();
  } finally {
    await handle.close().catch(() => {});
    await rm(lockPath, { force: true });
  }
}

/**
 * Fusionne des lignes de manifeste dans `index.json`, sous verrou.
 *
 * L'index est relu **sous le verrou** : ce qu'une autre lecture vient d'écrire
 * est vu, et sa ligne n'est pas écrasée. `order` fixe la place des couches
 * connues ; une ligne qu'aucun fichier ne porte plus reste tant que
 * `replace` est faux (une relecture d'une couche ne retire pas les autres).
 * Avec `replace`, l'index est exactement `rows` — le mode `--reindex`.
 */
export async function fusionnerIndex({
  indexPath,
  rows = [],
  order = [],
  replace = false,
  ecrire,
} = {}) {
  if (typeof ecrire !== 'function')
    throw new TypeError('fusionnerIndex a besoin de l’écriture des relevés');
  return avecVerrouIndex(dirname(indexPath), async () => {
    const lignes = new Map();
    if (!replace) {
      let previous = null;
      try {
        previous = JSON.parse(await readFile(indexPath, 'utf8'));
      } catch {
        previous = null;
      }
      for (const row of previous?.layers || []) if (row?.id) lignes.set(row.id, row);
    }
    for (const row of rows) if (row?.id) lignes.set(row.id, row);
    const ids = [...new Set([...order, ...lignes.keys()])];
    const payload = {
      writtenAt: new Date().toISOString(),
      layers: ids.filter((id) => lignes.has(id)).map((id) => lignes.get(id)),
    };
    await ecrire({ path: indexPath, payload, label: 'index.json' });
    return payload;
  });
}
