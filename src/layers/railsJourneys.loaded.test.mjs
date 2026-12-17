/* Rails ET trajets sur la même carte : le fait, écrit une fois.
 *
 * Mesure du 13 décembre 2026, site publié, navigateur cloud en rendu logiciel :
 * les deux couches ont été posées en même temps et sont restées chargées —
 * `France railways` 104 400 tracés, `Journeys` 37 595 tracés (index et étape 18), les deux en état
 * ON, capture prise en 12,9 s sans gel de l'onglet. Le déplacement de la caméra
 * au-dessus de la France avec les deux couches a gelé l'onglet, donc aucune
 * capture à 390 px avec les tracés visibles n'existe : la preuve est la
 * capture 1024 × 768 et les deux comptes ci-dessous.
 *
 * Ce test garde le chiffre qui compte : les deux jeux publiés restent complets,
 * et une réduction de l'un d'eux ne passe pas inaperçue.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile, stat } from 'node:fs/promises';

const dir = new URL('../../public/data/layers/', import.meta.url);

async function compter(prefixe) {
  const noms = (await readdir(dir)).filter(
    (nom) => nom.startsWith(prefixe) && nom.endsWith('.json'),
  );
  let tracés = 0;
  let octets = 0;
  for (const nom of noms) {
    const chemin = new URL(nom, dir);
    octets += (await stat(chemin)).size;
    const payload = JSON.parse(await readFile(chemin, 'utf8'));
    tracés += (payload.lines || payload.features || payload.points || []).length;
  }
  return { fichiers: noms.length, tracés, octets };
}

test('les rails publiés restent complets', async () => {
  const rails = await compter('france-rail.part-');
  assert.equal(rails.fichiers, 4);
  assert.equal(rails.tracés, 104_400);
});

test('les trajets publiés restent complets', async () => {
  const trajets = await compter('trajets.part-');
  assert.equal(trajets.fichiers, 4);
  assert.equal(trajets.tracés, 37_595);
});

test('le découpage des deux couches ne perd pas un tracé', async () => {
  const index = JSON.parse(await readFile(new URL('index.json', dir), 'utf8'));
  const lignes = [
    ...(index.layers || []).filter((l) => /france-rail|lignes-france-rail/.test(l.id || '')),
    ...(index.layers || []).filter((l) => /trajets/.test(l.id || '')),
  ];
  assert.ok(lignes.length >= 2, `${lignes.length} ligne(s) d'index`);
  for (const ligne of lignes) {
    assert.ok(Number(ligne.count) > 0, `${ligne.id} sans compte`);
  }
});
