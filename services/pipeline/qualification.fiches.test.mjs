/* Les fiches du dépôt restent valides.
 *
 * `services/pipeline/qualification.fiches/` est du savoir versionné, pas un
 * cache : chaque fichier est une fiche du schéma du Pipeline. Ce test lit le
 * dossier et refuse qu'une fiche s'y abîme — champ manquant, forme inconnue,
 * source qui ne correspond pas au nom du fichier, ou fiche non qualifiée.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { normaliseFiche } from './domain/qualification.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const FICHES_DIR = join(here, 'qualification.fiches');

const files = readdirSync(FICHES_DIR)
  .filter((name) => name.endsWith('.json'))
  .sort();

test('le dossier des fiches porte au moins dix sources qualifiées', () => {
  assert.ok(
    files.length >= 10,
    `attendu au moins 10 fiches, trouvé ${files.length} : ${files.join(', ')}`,
  );
});

for (const name of files) {
  test(`la fiche ${name} passe la validation du Pipeline`, () => {
    const raw = readFileSync(join(FICHES_DIR, name), 'utf8');
    let parsed;
    assert.doesNotThrow(() => {
      parsed = JSON.parse(raw);
    }, `${name} n'est pas du JSON lisible`);

    const result = normaliseFiche(parsed);
    assert.equal(
      result.ok,
      true,
      `${name} est refusée : ${result.ok ? '' : result.message}`,
    );

    const { fiche } = result;
    const expected = name.replace(/\.json$/, '');
    assert.equal(fiche.source, expected, `${name} décrit « ${fiche.source} »`);
    assert.equal(
      fiche.statut,
      'qualifie',
      `${name} n'est pas qualifiée : « ${fiche.statut} »`,
    );
    assert.ok(fiche.rendus.length >= 2, `${name} ne propose qu'un rendu`);
    assert.ok(
      new Set(fiche.rendus.map((rendu) => rendu.mode)).size === fiche.rendus.length,
      `${name} répète un mode de rendu`,
    );
    assert.ok(fiche.impossible.length >= 1, `${name} ne nomme aucune limite`);
    assert.ok(raw.endsWith('\n'), `${name} ne finit pas par un saut de ligne`);
  });
}
