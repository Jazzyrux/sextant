#!/usr/bin/env node
/**
 * Écrit l'index de recherche des couches : un fichier, lu par la recherche.
 *
 * L'index range, pour chaque couche vivante, son nom dans chaque langue, ce
 * qu'elle mesure, son thème, son pays ou sa couverture, ses variables, sa
 * période, sa licence, l'état de ses données (et le nombre de points publiés),
 * les formes et les rendus que sa fiche de qualification autorise, et sa date
 * de fraîcheur. Une couche sans données entre dans l'index et le dit : elle ne
 * disparaît pas, la recherche la garde et la marque.
 *
 * La sortie vit dans `dist/` : elle se produit au build et ne se versionne
 * jamais. `--out <chemin>` écrit ailleurs, pour un test qui reconstruit.
 *
 * Usage :
 *   node scripts/build-layer-search-index.mjs                 # dist/data/layers-search.json
 *   node scripts/build-layer-search-index.mjs --out /tmp/x.json
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildLayerSearchIndexFile } from '../services/search/buildLayerSearchIndex.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const outIndex = args.indexOf('--out');
const target = outIndex >= 0 ? args[outIndex + 1] : 'dist/data/layers-search.json';
const outPath = resolve(root, target);

buildLayerSearchIndexFile(outPath).then(({ index, text }) => {
  const count = index.compte;
  console.log(
    `layers-search.json · ${count.couches} couches · ${count.avecDonnees} avec données · ` +
      `${count.sansDonnees} sans données · ${count.avecFiche} qualifiées · ` +
      `${Buffer.byteLength(text, 'utf8')} octets`,
  );
});
