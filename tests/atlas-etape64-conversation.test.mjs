import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extraireDossier, repondreDossierMetier } from '../scripts/atlas-dossier-metier.mjs';

const env = {
  ASSETS: {
    fetch: async (req) => {
      const url = new URL(req.url);
      const path = new URL(`../public${url.pathname}`, import.meta.url);
      try {
        const body = await readFile(path);
        return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } });
      } catch {
        return new Response('{}', { status: 404 });
      }
    },
  },
};

test('étape 64 — le marqueur de dossier se relit dans l’historique et la relance d’implantation recalcule sans réseau', async () => {
  const message = "Je veux ouvrir une boulangerie-pâtisserie dans le bassin de Châteaudun (28). Contraintes: au moins 8 000 habitants dans la commune ou à moins de 10 minutes, au plus 2 boulangeries-pâtisseries concurrentes (NAF 10.71C) à moins de 5 minutes, et prix DVF médian au m² inférieur à 1 500 €. Compare Châteaudun, Mainvilliers et Saint-Lubin-des-Joncherets.";
  let appelsReseau = 0;
  const fetchImpl = async (url) => {
    appelsReseau += 1;
    const u = String(url);
    if (u.includes('geo.api.gouv.fr/departements')) return Response.json([{ nom: 'Eure-et-Loir', code: '28' }]);
    if (u.includes('geo.api.gouv.fr/communes')) return Response.json([
      { nom: 'Châteaudun', code: '28085', population: 12830, centre: { type: 'Point', coordinates: [1.34, 48.07] }, contour: null },
      { nom: 'Mainvilliers', code: '28229', population: 10629, centre: { type: 'Point', coordinates: [1.46, 48.45] }, contour: null },
      { nom: 'Saint-Lubin-des-Joncherets', code: '28347', population: 4116, centre: { type: 'Point', coordinates: [1.2, 48.77] }, contour: null },
    ]);
    throw new Error(`réseau interdit dans ce test : ${u}`);
  };
  const first = await repondreDossierMetier(message, { env, requestUrl: 'https://atlas.internal/', fetchImpl });
  assert.equal(first.ok, true);
  assert.match(first.texte, /<!--ATLAS-DOSSIER:[A-Za-z0-9+/=]+-->/);
  const dossier = extraireDossier([{ role: 'user', content: message }, { role: 'assistant', content: first.texte }]);
  assert.equal(dossier.scenario, 'implantation');
  assert.equal(dossier.rows.length, 3);
  assert.equal(dossier.rows[0].commune.nom, 'Châteaudun');
  assert.equal(dossier.rows[0].total, 31);

  appelsReseau = 0;
  const relance = await repondreDossierMetier('et avec 3 concurrents max ?', {
    env, requestUrl: 'https://atlas.internal/', fetchImpl,
    historique: [{ role: 'user', content: message }, { role: 'assistant', content: first.texte }, { role: 'user', content: 'et avec 3 concurrents max ?' }],
  });
  assert.equal(relance.ok, true);
  assert.equal(relance.relance, true);
  assert.equal(relance.scenario, 'implantation');
  assert.equal(appelsReseau, 0, 'la relance de seuil ne relit aucune source réseau');
  assert.match(relance.texte, /plafond concurrents porté à 3/);
  assert.match(relance.texte, /≤ 3 concurrents/);
  assert.doesNotMatch(relance.texte, /Dossier métier non abouti|HTTP \d{3}/);
  const d2 = extraireDossier([{ role: 'assistant', content: relance.texte }]);
  assert.equal(d2.criteres.maxConcurrents, 3);
});

test('étape 64 — une relance logistique explica Villemandeur et applique le seuil de 30 min', async () => {
  const message = "Je cherche un site pour un entrepôt logistique autour de Saint-Jean-de-la-Ruelle (45), dans l'agglomération d'Orléans. Contraintes: prix DVF au m² bas, exposition aux risques Géorisques faible, accès routier rapide, et bassin de main-d'œuvre de plus de 20 000 habitants. Compare Saint-Jean-de-la-Ruelle, Fleury-les-Aubrais et Villemandeur: donne pour chacune le prix DVF au m², le nombre de risques Géorisques, la population et l'accessibilité.";
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('geo.api.gouv.fr/departements')) return Response.json([{ nom: 'Loiret', code: '45' }]);
    if (u.includes('geo.api.gouv.fr/communes')) return Response.json([
      { nom: 'Saint-Jean-de-la-Ruelle', code: '45285', population: 16768, centre: { type: 'Point', coordinates: [1.87, 47.91] }, contour: { type: 'Polygon', coordinates: [[[1.85, 47.9], [1.89, 47.9], [1.89, 47.92], [1.85, 47.92], [1.85, 47.9]]] } },
      { nom: 'Fleury-les-Aubrais', code: '45147', population: 21804, centre: { type: 'Point', coordinates: [1.92, 47.93] }, contour: { type: 'Polygon', coordinates: [[[1.9, 47.92], [1.94, 47.92], [1.94, 47.95], [1.9, 47.95], [1.9, 47.92]]] } },
      { nom: 'Villemandeur', code: '45338', population: 7078, centre: { type: 'Point', coordinates: [2.72, 47.99] }, contour: { type: 'Polygon', coordinates: [[[2.7, 47.97], [2.74, 47.97], [2.74, 48.01], [2.7, 48.01], [2.7, 47.97]]] } },
      { nom: 'Orléans', code: '45234', population: 116000, centre: { type: 'Point', coordinates: [1.9, 47.9] }, contour: { type: 'Polygon', coordinates: [[[1.88, 47.88], [1.92, 47.88], [1.92, 47.92], [1.88, 47.92], [1.88, 47.88]]] } },
    ]);
    if (u.includes('geo.gouv.fr') && u.includes('itineraire')) return Response.json({});
    throw new Error(`réseau inattendu ${u}`);
  };
  // Le premier appel DVF/Géorisques/Géoplateforme est simulé par des assets locaux ; on saute le réseau via un historique déjà construit.
  const dossier = {
    v: 1, scenario: 'logistique', dept: '45', deptLabel: 'Loiret (45)', consult: '2026-12-23',
    criteres: { popMin: 20000, maxAccessMin: 30, refNom: 'Orléans' }, refNom: 'Orléans',
    rows: [
      { code: '45285', nom: 'Saint-Jean-de-la-Ruelle', pop: 16768, dvfMedian: 1857, dvfVentes: 367, riskEvenements: 14, riskCellules: 1, accessMin: 16, accessKm: 6.2 },
      { code: '45147', nom: 'Fleury-les-Aubrais', pop: 21804, dvfMedian: 2077, dvfVentes: 494, riskEvenements: 7, riskCellules: 2, accessMin: 28, accessKm: 14.4 },
      { code: '45338', nom: 'Villemandeur', pop: 7078, dvfMedian: 1619, dvfVentes: 154, riskEvenements: 3, riskCellules: 1, accessMin: 74, accessKm: 109.7 },
    ],
  };
  const json = JSON.stringify(dossier);
  const b64 = Buffer.from(json, 'utf8').toString('base64');
  const hist = [{ role: 'assistant', content: `réponse initiale\n\n<!--ATLAS-DOSSIER:${b64}-->` }];
  const why = await repondreDossierMetier('pourquoi Villemandeur sort 1er avec 74 min ?', { env, requestUrl: 'https://atlas.internal/', fetchImpl, historique: hist });
  assert.equal(why.relance, true);
  assert.match(why.texte, /Villemandeur n'est plus classée 1re/);
  assert.match(why.texte, /74 min \/ 109,7 km/);
  assert.match(why.texte, /2\/4/);
  const seuil = await repondreDossierMetier('et à moins de 30 min d\'Orléans ?', { env, requestUrl: 'https://atlas.internal/', fetchImpl, historique: hist });
  assert.match(seuil.texte, /Fleury-les-Aubrais sort 1re/);
  assert.match(seuil.texte, /1 cellule/);
  assert.doesNotMatch(seuil.texte, /1 cellules/);
  assert.doesNotMatch(why.texte + seuil.texte, /Dossier métier non abouti|HTTP \d{3}/);
});
