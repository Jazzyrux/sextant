import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { repondreDossierMetier } from '../scripts/atlas-dossier-metier.mjs';

const env = {
  ASSETS: {
    fetch: async (req) => {
      const url = new URL(req.url);
      const path = new URL(`../public${url.pathname}`, import.meta.url);
      try { return new Response(await readFile(path), { status: 200, headers: { 'content-type': 'application/json' } }); }
      catch { return new Response('{}', { status: 404 }); }
    },
  },
};
const marqueur = (d) => `<!--ATLAS-DOSSIER:${Buffer.from(JSON.stringify(d), 'utf8').toString('base64')}-->`;
const histDossier = (d) => [{ role: 'assistant', content: marqueur(d) }];
const point = (lon, lat) => ({ type: 'Point', coordinates: [lon, lat] });

test('étape 67 — M&A : le plafond €/m² sort Le Havre (2 276 €/m²) et « ≥ 2 établissements » n’est plus ajouté sans demande', async () => {
  const resultats = [
    { siren: '413512138', nom_complet: 'TANK SOLUTIONS NORMANDIE', tranche_effectif_salarie: '21', nombre_etablissements_ouverts: 3, siege: { commune: '76351', libelle_commune: 'Le Havre', departement: '76', date_creation: '1997-08-01' } },
    { siren: '984369710', nom_complet: 'KING CLEANER', tranche_effectif_salarie: '21', nombre_etablissements_ouverts: 1, siege: { commune: '76351', libelle_commune: 'Le Havre', departement: '76', date_creation: '2024-02-01' } },
  ];
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('geo.api.gouv.fr/departements')) return Response.json([{ nom: 'Seine-Maritime', code: '76' }]);
    if (u.includes('codeDepartement=76')) return Response.json([
      { nom: 'Le Havre', code: '76351', population: 168000, centre: point(0.11, 49.49), contour: null },
      { nom: 'Cléon', code: '76178', population: 5000, centre: point(1.04, 49.31), contour: null },
    ]);
    if (u.includes('geo.api.gouv.fr/communes')) return Response.json([]);
    if (u.includes('recherche-entreprises.api.gouv.fr')) return Response.json({ total_results: resultats.length, results: resultats });
    throw new Error(`réseau inattendu : ${u}`);
  };
  const out = await repondreDossierMetier('Je veux racheter une entreprise de nettoyage en Seine-Maritime (76), avec un plafond de 2 000 €/m².', { env, requestUrl: 'https://atlas.internal/', fetchImpl });
  assert.equal(out.scenario, 'mna');
  assert.equal(out.dossier.criteres.dvfMax, 2000);
  assert.equal(out.dossier.criteres.minEtab, null, 'le seuil « au moins 2 établissements actifs » n’est pas ajouté');
  assert.doesNotMatch(out.texte, /au moins 2 établissements actifs/);
  assert.match(out.texte, /plafond de la demande/);
  // Le Havre 2 276 €/m² : jamais présenté comme conforme.
  const rows = (out.texte.match(/^\| \d+ \|.*$/gm) || []);
  assert.ok(rows.every((r) => !(/Le Havre/.test(r) && /aucun/i.test(r))), 'Le Havre ne peut pas avoir « Écart : aucun »');
  assert.ok(!out.dossier.cibles.some((c) => c.commune?.nom === 'Le Havre' && c.ok), 'Le Havre au-dessus du plafond n’est pas retenu');
});

test('étape 67 — boulangerie : « moins de 2 concurrents dans la commune » est strict et porte sur la commune, DVF logement dit approximatif', async () => {
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('geo.api.gouv.fr/departements')) return Response.json([{ nom: 'Eure-et-Loir', code: '28' }]);
    if (u.includes('codeDepartement=28')) return Response.json([
      { nom: 'Châteaudun', code: '28085', population: 12830, centre: point(1.34, 48.07), contour: null },
      { nom: 'Mainvilliers', code: '28229', population: 10629, centre: point(1.46, 48.45), contour: null },
    ]);
    if (u.includes('geo.api.gouv.fr/communes')) return Response.json([]);
    throw new Error(`réseau inattendu : ${u}`);
  };
  const out = await repondreDossierMetier('Je veux ouvrir une boulangerie dans le 28 à Châteaudun ou Mainvilliers. Moins de 2 concurrents dans la commune, local sous 1 600 €/m².', { env, requestUrl: 'https://atlas.internal/', fetchImpl });
  assert.equal(out.scenario, 'implantation');
  assert.equal(out.dossier.criteres.maxConcurrents, 2);
  assert.equal(out.dossier.criteres.maxConcurrentsMode, 'lt');
  assert.match(out.texte, /moins de 2 concurrents dans la commune/);
  assert.doesNotMatch(out.texte, /≤ 2 concurrents/);
  assert.doesNotMatch(out.texte, /\| Concurrents[^|]*5 min/);
  assert.match(out.texte, /Concurrents NAF 10\.71C \(commune\)/);
  assert.match(out.texte, /approchée par le prix DVF médian des logements/);
  assert.ok(out.dossier.rows.every((r) => r.concurrents === undefined || r.concurrents === null || typeof r.concurrents === 'number'));
  assert.match(out.texte, /manque : moins de 2 concurrents dans la commune/);
  const hist = [{ role: 'user', content: 'boulangerie' }, { role: 'assistant', content: out.texte }];
  const rel = await repondreDossierMetier('Quelles communes passent, et laquelle est la moins chère au m² ?', { env, requestUrl: 'https://atlas.internal/', fetchImpl, historique: hist });
  assert.equal(rel.relance, true);
  assert.match(rel.texte, /moins de 2 concurrents dans la commune/);
  assert.doesNotMatch(rel.texte, /≤ 2 concurrents/);
});

test('étape 67 — prospection : la métropole grenobloise est appliquée en relance et le total est recalculé sur l’EPCI', async () => {
  const resultats = Array.from({ length: 12 }, (_, i) => ({ siren: String(800000000 + i), nom: `Transport ${i + 1}`, code: i < 4 ? '38185' : '38200', commune: i < 4 ? 'Grenoble' : 'Vienne', centre: { lon: 5.72, lat: 45.18 }, tranche: '12', trancheLabel: '20 à 49 salariés' }));
  const dossier = { v: 1, scenario: 'prospection', dept: '38', deptLabel: 'Isère (38)', naf: '49.41A', consult: '2026-12-24', criteres: { tranches: ['11', '12'] }, resultats, total: 35 };
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('geo.api.gouv.fr/communes?nom=grenobl')) return Response.json([{ nom: 'Grenoble', code: '38185', codeDepartement: '38', codeEpci: '200040715', centre: point(5.72, 45.18), population: 158000 }]);
    if (u.includes('geo.api.gouv.fr/epcis/200040715/communes')) return Response.json([
      { nom: 'Grenoble', code: '38185', population: 158000, centre: point(5.72, 45.18) },
      { nom: 'Échirolles', code: '38151', population: 37000, centre: point(5.71, 45.14) },
    ]);
    if (u.includes('geo.api.gouv.fr/epcis/200040715')) return Response.json({ nom: 'Grenoble-Alpes-Métropole', code: '200040715' });
    if (u.includes('recherche-entreprises.api.gouv.fr')) return Response.json({ total_results: 1, results: [] });
    if (u.includes('geo.api.gouv.fr/communes')) return Response.json([]);
    throw new Error(`réseau inattendu : ${u}`);
  };
  const out = await repondreDossierMetier('Et pour les 20 à 49 salariés dans la métropole grenobloise ?', { env, requestUrl: 'https://atlas.internal/', fetchImpl, historique: histDossier(dossier) });
  assert.equal(out.relance, true);
  assert.equal(out.scenario, 'prospection');
  assert.match(out.texte, /Grenoble-Alpes-Métropole \(EPCI 200040715\)/);
  assert.match(out.texte, /total recalculé sur ce périmètre/);
  assert.match(out.texte, /Ce total n'est pas celui du département 38 entier/);
  assert.ok(out.dossier.criteres.epci === '200040715' || out.dossier.epci === '200040715');
  assert.equal(out.dossier.criteres.tranches.join(','), '12');
});

test('étape 67 — tournée, santé, logistique : aucun seuil inventé, « juste la population » efface les autres, zones sous-dotées non mesuré', async () => {
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('geo.api.gouv.fr/departements')) return Response.json([{ nom: 'Hauts-de-Seine', code: '92' }, { nom: 'Ardennes', code: '08' }]);
    if (u.includes('codeDepartement=92')) return Response.json([
      { nom: 'Chaville', code: '92022', population: 20400, centre: point(2.19, 48.81), contour: null },
      { nom: 'Garches', code: '92033', population: 17743, centre: point(2.18, 48.84), contour: null },
      { nom: 'Sèvres', code: '92072', population: 23500, centre: point(2.22, 48.82), contour: null },
      { nom: 'Meudon', code: '92048', population: 45000, centre: point(2.24, 48.81), contour: null },
    ]);
    if (u.includes('codeDepartement=08')) return Response.json([
      { nom: 'Sedan', code: '08409', population: 16667, centre: point(4.94, 49.7), contour: null },
      { nom: 'Balan', code: '08043', population: 1579, centre: point(4.94, 49.69), contour: null },
    ]);
    if (u.includes('geo.api.gouv.fr/communes')) return Response.json([]);
    throw new Error(`réseau inattendu : ${u}`);
  };
  const tournee = await repondreDossierMetier('Organise une tournée de pharmacies à Chaville (92).', { env, requestUrl: 'https://atlas.internal/', fetchImpl, fetchImplOsrm: null });
  assert.equal(tournee.dossier.criteres.popMin ?? null, null);
  assert.equal(tournee.dossier.criteres.maxPharma ?? null, null);
  assert.equal(tournee.dossier.criteres.maxDurationMin ?? null, null);
  assert.match(tournee.texte, /Aucun seuil de population ou d'officines n'est ajouté sans demande/);

  const sante = await repondreDossierMetier('Je cherche une maison de santé autour de Sedan (08).', { env, requestUrl: 'https://atlas.internal/', fetchImpl });
  assert.equal(sante.scenario, 'sante');
  assert.ok(!sante.dossier.criteres.dvf, 'pas de critère DVF ajouté');
  assert.ok(!sante.dossier.criteres.risques, 'pas de critère risques ajouté');
  assert.equal(sante.dossier.criteres.popMin ?? null, null);
  assert.match(sante.texte, /Zones sous-dotées en offre de soins\*\* : densité de généralistes mesurée par commune/);
  assert.match(sante.texte, /seuil de sous-dotation non fourni/);

  const dossierSante = { ...sante.dossier, criteres: { dvf: true, dvfMax: 1300, risques: true }, rows: [
    { code: '08409', nom: 'Sedan', centre: { lon: 4.94, lat: 49.7 }, pop: 16667, dvfMedian: 1100, dvfVentes: 200, riskEvenements: 3, riskCellules: 2, centres: 1, centresGeneralistes: 1 },
    { code: '08043', nom: 'Balan', centre: { lon: 4.94, lat: 49.69 }, pop: 1579, dvfMedian: 1200, dvfVentes: 50, riskEvenements: 3, riskCellules: 2, centres: 0, centresGeneralistes: 0 },
  ] };
  const justePop = await repondreDossierMetier('Garde juste la population.', { env, requestUrl: 'https://atlas.internal/', fetchImpl, historique: histDossier(dossierSante) });
  assert.equal(justePop.relance, true);
  assert.equal(justePop.dossier.criteres.dvf, false);
  assert.equal(justePop.dossier.criteres.risques, false);
  assert.equal(justePop.dossier.criteres.popMin ?? null, null, 'aucun seuil chiffré ajouté');
  assert.doesNotMatch(justePop.texte, /DVF médian < 1\s300/);
  assert.doesNotMatch(justePop.texte, /risques Géorisques limités/);
  assert.match(justePop.texte, /Classement recalculé par la population/);
});

test('étape 67 — logistique : un critère non mesuré (A10) ne compte jamais dans le classement et n’est pas « déjà couvert »', async () => {
  const dossier = {
    v: 1, scenario: 'logistique', dept: '45', deptLabel: 'Loiret (45)', consult: '2026-12-24', ancreCode: '45234',
    criteres: { popMin: null, maxAccessMin: 30, refNom: 'A10', refAutoroute: 'A10', surfaceM2: 3000, prix: false, risques: false },
    rows: [
      { code: '45234', nom: 'Orléans', centre: { lon: 1.9, lat: 47.9 }, pop: 116000, dvfMedian: 2100, dvfVentes: 500, riskEvenements: 10, riskCellules: 2, accessMin: null, accessKm: null },
      { code: '45147', nom: 'Fleury-les-Aubrais', centre: { lon: 1.92, lat: 47.93 }, pop: 21804, dvfMedian: 1700, dvfVentes: 300, riskEvenements: 4, riskCellules: 1, accessMin: null, accessKm: null },
      { code: '45338', nom: 'Villemandeur', centre: { lon: 2.72, lat: 47.99 }, pop: 7078, dvfMedian: 1600, dvfVentes: 100, riskEvenements: 2, riskCellules: 1, accessMin: null, accessKm: null },
    ],
  };
  const out = await repondreDossierMetier('Ajoute plus de 15 000 habitants et un accès de 30 min maximum.', { env: {}, requestUrl: 'https://atlas.internal/', fetchImpl: async () => { throw new Error('pas de réseau attendu'); }, historique: histDossier(dossier) });
  assert.equal(out.relance, true);
  assert.equal(out.dossier.criteres.popMin, 15000);
  assert.match(out.texte, /non mesuré : hors classement/);
  assert.doesNotMatch(out.texte, /déjà couvert par le seuil du dossier/);
  assert.match(out.texte, /1\/1 critères mesurés/);
  assert.ok(out.dossier.rows.every((r) => r.accessMin === null), 'aucun temps vers A10 inventé');
  assert.match(out.texte, /Accès à A10\*\* : non mesuré|Accès à A10\*\* : non mesuré —/);
  assert.equal(out.action?.action, 'dossier');
  const leg = out.action.legend.map((l) => l.label).join(' | ');
  assert.match(leg, /commune de référence/);
});

test('étape 67 — égalité Sedan / Balan dite, aucun avantage établi, aucun marqueur de commune retenue seul', async () => {
  const dossier = {
    v: 1, scenario: 'sante', dept: '08', deptLabel: 'Ardennes (08)', consult: '2026-12-24', ancreCode: '08409',
    criteres: { popMin: 1000, dvf: true, dvfMax: 1300, risques: true },
    rows: [
      { code: '08409', nom: 'Sedan', centre: { lon: 4.94, lat: 49.7 }, pop: 16667, dvfMedian: 1100, dvfVentes: 200, riskEvenements: 3, riskCellules: 2, centres: 1, centresGeneralistes: 1 },
      { code: '08043', nom: 'Balan', centre: { lon: 4.94, lat: 49.69 }, pop: 1579, dvfMedian: 1200, dvfVentes: 50, riskEvenements: 3, riskCellules: 2, centres: 0, centresGeneralistes: 0 },
    ],
  };
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('geo.api.gouv.fr/communes')) return Response.json([]);
    throw new Error(`réseau inattendu : ${u}`);
  };
  const out = await repondreDossierMetier('Compare Sedan et Balan.', { env, requestUrl: 'https://atlas.internal/', fetchImpl, historique: histDossier(dossier) });
  assert.equal(out.relance, true);
  assert.match(out.texte, /égalité \(Sedan 3\/3 et Balan 3\/3\)/);
  assert.match(out.texte, /Aucun avantage n'est établi/);
  assert.match(out.texte, /pour trancher, il faut un critère supplémentaire demandé/i);
  assert.equal(out.dossier.exaequo.length, 2);
  assert.equal(out.dossier.bestCode, null);
  assert.equal(out.action?.action, 'dossier');
  assert.ok(out.action.communes.filter((c) => c.exaequo).length === 2);
  assert.ok(!out.action.communes.some((c) => c.retenue && !c.exaequo));
  assert.match(out.action.legend.map((l) => l.label).join(' | '), /commune à égalité/);
});

test('étape 67 — carte : tracé de tournée avec segments, cadrage sur l’emprise, overlay front lisible (source)', async () => {
  const js = await readFile(new URL('../public/atlas/experience-integration.js', import.meta.url), 'utf8');
  const css = await readFile(new URL('../public/atlas/experience-integration.css', import.meta.url), 'utf8');
  const ai = await readFile(new URL('../public/atlas/ai-workspace.js', import.meta.url), 'utf8');
  for (const needle of ['showDossierOverlay', 'drawDossierOverlay', 'wrapCanvasText', 'dossierSafeTop', 'atlas-dossier-overlay', 'overlaps', 'flèches']) {
    assert.ok(js.includes(needle), `overlay : ${needle}`);
  }
  assert.match(css, /body\.atlas-dossier-overlay #cartography-legend/);
  assert.match(css, /body\.atlas-dossier-overlay #tooltip/);
  assert.match(ai, /fitDossierZoom/);
  assert.match(ai, /bbox/);
  // Tournée : 4 arrêts par défaut → 4 tronçons + retour = 5 segments, tous posés dans l'action.
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('geo.api.gouv.fr/departements')) return Response.json([{ nom: 'Hauts-de-Seine', code: '92' }]);
    if (u.includes('codeDepartement=92')) return Response.json([
      { nom: 'Chaville', code: '92022', population: 20400, centre: point(2.19, 48.81), contour: null },
      { nom: 'Garches', code: '92033', population: 17743, centre: point(2.18, 48.84), contour: null },
    ]);
    if (u.includes('geo.api.gouv.fr/communes')) return Response.json([]);
    throw new Error(`réseau inattendu : ${u}`);
  };
  const dossier = {
    v: 1, scenario: 'tournee', dept: '92', deptLabel: 'Hauts-de-Seine (92)', consult: '2026-12-24',
    criteres: { popMin: null, maxPharma: null, maxDurationMin: null, nStops: 3 },
    depart: { code: '92022', nom: 'Chaville', centre: { lon: 2.19, lat: 48.81 } },
    candidats: [
      { code: '92022', nom: 'Chaville', population: 20400, pharmacies: 3, centre: { lon: 2.19, lat: 48.81 } },
      { code: '92033', nom: 'Garches', population: 17743, pharmacies: 4, centre: { lon: 2.18, lat: 48.84 } },
      { code: '92072', nom: 'Sèvres', population: 23500, pharmacies: 5, centre: { lon: 2.22, lat: 48.82 } },
      { code: '92048', nom: 'Meudon', population: 45000, pharmacies: 6, centre: { lon: 2.24, lat: 48.81 } },
    ],
    picks: ['92033', '92072', '92048'],
    legs: [
      { de: 'Chaville', a: 'Garches', min: 5, km: 2.4 },
      { de: 'Garches', a: 'Sèvres', min: 6, km: 3.1 },
      { de: 'Sèvres', a: 'Meudon', min: 6, km: 3.0 },
      { de: 'Meudon', a: 'Chaville', min: 7, km: 3.5 },
    ],
  };
  const out = await repondreDossierMetier("Donne-moi l'ordre de passage et le temps de trajet réel.", { env, requestUrl: 'https://atlas.internal/', fetchImpl, historique: histDossier(dossier) });
  assert.equal(out.action?.action, 'dossier');
  assert.equal(out.action.lines.length, 4, '3 arrêts + retour = 4 segments');
  assert.ok(out.action.lines.every((l) => l.from && l.to && l.de && l.a));
  assert.equal(out.action.points.filter((p) => p.kind === 'arret').length, 3);
  assert.ok(out.action.points.some((p) => p.kind === 'depart'));
  assert.match(out.action.legend.map((l) => l.label).join(' | '), /tracé de la tournée/);
  const [w, s, e, n] = out.action.bbox;
  assert.ok(e - w < 0.5 && n - s < 0.5, 'cadrage sur l’emprise réelle, pas 200–500 km');
});
