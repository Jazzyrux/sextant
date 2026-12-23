import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runSimulationEngine } from '../src/layers/atlas/simulationEngine.js';
import { primitiveScore, primitiveSeuils, sourceManquanteSeuil } from '../src/layers/atlas/simulationPrimitives.js';

const BBOX = [5.9, 48.95, 6.3, 49.25];

function couchesMixite() {
  const dvfFeatures = [];
  const populationFeatures = [];
  for (let i = 0; i < 6; i += 1) {
    const lon = 5.95 + (i % 3) * 0.11;
    const lat = 49.0 + Math.floor(i / 3) * 0.12;
    dvfFeatures.push({
      id: `dvf-${i}`, lat, lon,
      properties: { ventes: 10 + i * 7, prixM2: 900 + i * 260 },
    });
    populationFeatures.push({
      id: `pop-${i}`, lat, lon,
      properties: { population: 1200 + i * 4100 },
    });
  }
  return {
    dvf: { ok: true, features: dvfFeatures, meta: { ok: true, source: { name: 'DVF — fichiers communaux ciblés', endpoint: 'https://files.data.gouv.fr/geo-dvf/latest/csv/', license: 'Licence Ouverte 2.0' } } },
    population: { ok: true, features: populationFeatures, meta: { ok: true, source: { name: 'INSEE — API géographique (geo.api.gouv.fr)', endpoint: 'https://geo.api.gouv.fr/communes', license: 'Licence Ouverte 2.0' } } },
  };
}

test('étape 62 — seuils non mesurables : conformité null, source manquante nommée, aucun poids', () => {
  const withLoyer = primitiveSeuils(
    [{ id: 'a', metriques: { prix_m2: 1200 } }, { id: 'b', metriques: { prix_m2: 1800 } }],
    { loyer_m2_max: 15, ecretement_loi_sru_min_pct: 20 },
  );
  assert.equal(withLoyer.resume.appliques, 0);
  assert.equal(withLoyer.resume.statut, 'non_mesuree');
  assert.equal(withLoyer.resume.conformes, null, 'pas de faux 0 conforme');
  assert.equal(withLoyer.resume.ecartes, null);
  assert.equal(withLoyer.items[0].conforme, null);
  assert.equal(withLoyer.resume.non_applicables.length, 2);
  assert.match(withLoyer.resume.non_applicables[0].source_manquante, /Carte des loyers/);
  assert.match(withLoyer.resume.non_applicables[1].source_manquante, /RPLS|SRU/);
  assert.equal(sourceManquanteSeuil('trafic_max_vehicules_j').includes('Cerema'), true);
  const withPrix = primitiveSeuils(
    [{ id: 'a', metriques: { prix_m2: 1200 } }, { id: 'b', metriques: { prix_m2: 1800 } }],
    { prix_m2_max: 1500, loyer_m2_max: 15 },
  );
  assert.equal(withPrix.resume.statut, 'mesuree');
  assert.equal(withPrix.resume.appliques, 1);
  assert.equal(withPrix.resume.conformes, 1);
  assert.equal(withPrix.resume.non_applicables.length, 1);
  assert.equal(withPrix.items.find((row) => row.id === 'b').conforme, false);
});

test('étape 62 — primitiveScore : critère non mesuré hors poids, score recalculable', () => {
  const scored = primitiveScore(
    [
      { id: 'a', metriques: { prix_m2: 1000, population: 500 } },
      { id: 'b', metriques: { prix_m2: 2000, population: 1500 } },
    ],
    [{ metrique: 'prix_m2', poids: 2, sens: 'min' }, { metrique: 'population', poids: 1, sens: 'max' }, { metrique: 'risques', poids: 3, sens: 'max' }],
  );
  const risques = scored.criteres.find((crit) => crit.metrique === 'risques');
  assert.equal(risques.mesure, false);
  assert.equal(risques.valeurs, 0);
  assert.equal(scored.poids_total, 3, 'seuls les critères mesurés pèsent (2 + 1)');
  const a = scored.items.find((row) => row.id === 'a');
  // prix 1000 (min, sens min) → note 100 ; population 500 (min, sens max) → note 0.
  assert.equal(a.scores_criteres.prix_m2, 100);
  assert.equal(a.scores_criteres.population, 0);
  assert.equal(a.score, 66.7);
  const recalc = Math.round(((2 * a.scores_criteres.prix_m2 / 100 + 1 * a.scores_criteres.population / 100) / 3) * 1000) / 10;
  assert.equal(recalc, a.score, 'le score se recalcule à la main depuis les notes affichées');
  const sansMesure = primitiveScore([{ id: 'x', metriques: { ventes: 3 } }], [{ metrique: 'risques', poids: 1, sens: 'max' }]);
  assert.equal(sansMesure.items[0].score, null, 'aucun score inventé sans critère mesuré');
});

test('étape 62 — ATL-00310 : conformité non mesurée expliquée, critères sourcés et datés, score inchangé', async () => {
  const mesureLe = '2026-12-23T10:00:00.000Z';
  const result = await runSimulationEngine({
    type: 'mixite_locative',
    zone: 'Département des Ardennes (08)',
    bbox: BBOX,
    seuils: { ecretement_loi_sru_min_pct: 20, loyer_m2_max: 15, part_sociale_min_pct: 16 },
    filtres: { maille: 'commune' },
    rendu: 'tableau_classe',
    couches: couchesMixite(),
    mesureLe,
  });
  assert.equal(result.ok, true);
  assert.equal(result.mesureLe, mesureLe);
  assert.equal(result.score.conformes, null, 'plus de 0 conforme présenté comme une mesure');
  assert.equal(result.totaux.maillesRetenues, null);
  assert.equal(result.score.conformite.statut, 'non_mesuree');
  assert.equal(result.score.conformite.testes, 3);
  assert.equal(result.score.conformite.non_applicables.length, 3);
  assert.ok(result.score.conformite.non_applicables.every((entry) => entry.non_mesure === true && entry.source_manquante));
  assert.equal(result.blocages.some((entry) => entry.code === 'aucune_maille_conforme'), false);
  const criteres = result.score.criteres;
  assert.equal(criteres.length, 3);
  assert.ok(criteres.every((crit) => crit.mesure === true));
  assert.equal(criteres.reduce((sum, crit) => sum + crit.contribution, 0), 1);
  const prix = criteres.find((crit) => crit.metrique === 'prix_m2');
  assert.equal(prix.poids, 2);
  assert.equal(prix.sens, 'min');
  assert.equal(prix.sources[0].couche, 'dvf');
  assert.equal(prix.sources[0].consulteLe, mesureLe);
  assert.match(prix.sources[0].source, /DVF/);
  assert.ok(prix.min < prix.max);
  assert.ok(result.sources.every((src) => src.consulteLe === mesureLe));
  const ligne = result.tableau.lignes[0];
  assert.ok(ligne.notes_criteres && Object.keys(ligne.notes_criteres).length === 3);
  assert.equal(ligne.seuils.conforme, null);
  assert.match(result.score.recalcul.formule, /score global = moyenne/);
  // Score = moyenne des scores des mailles réelles, sans seuil écarté.
  const moyenne = Math.round((result.tableau.lignes.reduce((sum, row) => sum + row.score, 0) / result.tableau.lignes.length) * 10) / 10;
  assert.equal(result.score.global, moyenne);
});

test('étape 62 — cas normal : seuils mesurables appliqués, mailles conformes comptées', async () => {
  const result = await runSimulationEngine({
    type: 'mixite_locative',
    bbox: BBOX,
    seuils: { prix_m2_max: 1500, loyer_m2_max: 15 },
    filtres: { maille: 'commune' },
    rendu: 'tableau_classe',
    couches: couchesMixite(),
    mesureLe: '2026-12-23T10:00:00.000Z',
  });
  assert.equal(result.ok, true);
  assert.equal(result.score.conformite.statut, 'mesuree');
  assert.equal(result.score.conformite.appliques, 1);
  assert.ok(result.score.conformite.conformes > 0, 'un cas normal rend des mailles conformes');
  assert.equal(result.score.conformite.non_applicables.length, 1);
  assert.equal(result.score.conformes, result.score.conformite.conformes);
  assert.ok(result.tableau.lignes.some((row) => row.conforme === true));
  assert.ok(result.tableau.lignes.some((row) => row.conforme === false));
  // Le score global retenu porte sur les mailles conformes.
  const conformes = result.tableau.lignes.filter((row) => row.conforme === true);
  const moyenne = Math.round((conformes.reduce((sum, row) => sum + row.score, 0) / conformes.length) * 10) / 10;
  assert.equal(result.score.global, moyenne);
});

test('étape 62 — chat et panneau : réponse sourcée, date de mesure, conformité non mesurée lisible', async () => {
  const worker = await readFile(new URL('../scripts/site-worker.mjs', import.meta.url), 'utf8');
  assert.match(worker, /function aiSimulationReponseTexte\(result\)/);
  assert.match(worker, /NON MESURÉ — source manquante/);
  assert.match(worker, /mesureLe: payload\.mesureLe \|\| payload\.score\?\.mesureLe/);
  assert.match(worker, /const content = aiSimulationReponseTexte\(toolResult\);/);
  assert.match(worker, /actionSim = \{\s*type: 'map', action: 'frameZone'/);
  const route = await readFile(new URL('../scripts/atlas-simulation.mjs', import.meta.url), 'utf8');
  assert.match(route, /const mesureLe = new Date\(typeof options\.clock === 'function' \? options\.clock\(\) : Date\.now\(\)\)\.toISOString\(\);/);
  assert.match(route, /result\.mesureLe = mesureLe;/);
  assert.match(route, /const bindingCouche = typeof options\?\.fetchImpl !== 'function'/);
  assert.match(route, /const zfUrl = new URL\(ZONE_FLUX_ROUTE, options\?\.requestUrl \|\| 'https:\/\/atlas\.internal'\);/);
  const ui = await readFile(new URL('../public/atlas/simulation.js', import.meta.url), 'utf8');
  assert.match(ui, /Détail du score · critère par critère/);
  assert.match(ui, /NON MESURÉ/);
  assert.match(ui, /conformité non mesurée \(aucun seuil mesurable\)/);
  assert.match(ui, /Notes critères \(0–100\)/);
});
