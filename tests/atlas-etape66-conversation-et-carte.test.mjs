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

function geoFetch() {
  return async (url) => {
    const u = String(url);
    if (u.includes('geo.api.gouv.fr/departements')) return Response.json([{ nom: 'Eure-et-Loir', code: '28' }, { nom: 'Ardennes', code: '08' }]);
    if (u.includes('codeDepartement=28')) return Response.json([
      { nom: 'Châteaudun', code: '28085', population: 12830, centre: { type: 'Point', coordinates: [1.34, 48.07] }, contour: null },
      { nom: 'Mainvilliers', code: '28229', population: 10629, centre: { type: 'Point', coordinates: [1.46, 48.45] }, contour: null },
    ]);
    if (u.includes('codeDepartement=08')) return Response.json([
      { nom: 'Sedan', code: '08409', population: 16200, centre: { type: 'Point', coordinates: [4.94, 49.7] }, contour: { type: 'Polygon', coordinates: [[[4.9, 49.68], [4.98, 49.68], [4.98, 49.72], [4.9, 49.72], [4.9, 49.68]]] } },
      { nom: 'Rethel', code: '08362', population: 7400, centre: { type: 'Point', coordinates: [4.36, 49.51] }, contour: { type: 'Polygon', coordinates: [[[4.33, 49.49], [4.39, 49.49], [4.39, 49.53], [4.33, 49.53], [4.33, 49.49]]] } },
    ]);
    if (u.includes('geo.api.gouv.fr/communes')) return Response.json([]);
    throw new Error(`réseau inattendu : ${u}`);
  };
}

test('étape 66 — une conversation existante ouvre un nouveau dossier quand le métier change, et une relance garde le sien', async () => {
  const first = await repondreDossierMetier("Je veux ouvrir une boulangerie dans le 28 à Châteaudun. Moins de 2 concurrents, local sous 1 600 €/m².", { env, requestUrl: 'https://atlas.internal/', fetchImpl: geoFetch() });
  assert.equal(first.scenario, 'implantation');
  assert.equal(first.action?.type, 'map');
  assert.equal(first.action?.action, 'dossier');
  assert.ok(first.action.communes.length >= 1);
  assert.ok(first.action.legend.length >= 2);
  assert.match(first.action.source, /contours communaux geo\.api\.gouv\.fr/);
  assert.match(first.texte, /\*\*Carte\*\* : action posée/);
  const hist = [{ role: 'user', content: 'boulangerie' }, { role: 'assistant', content: first.texte }];

  const relance = await repondreDossierMetier('et avec 3 concurrents max ?', { env, requestUrl: 'https://atlas.internal/', fetchImpl: geoFetch(), historique: hist });
  assert.equal(relance.relance, true);
  assert.equal(relance.scenario, 'implantation');
  assert.equal(relance.dossier.criteres.maxConcurrents, 3);
  assert.equal(relance.action?.action, 'dossier');
  assert.ok(relance.action.communes.length >= 1);
  assert.match(relance.texte, /\*\*Carte\*\* : action posée/);

  const second = await repondreDossierMetier("Je cherche une maison de santé autour de Sedan (08).", { env, requestUrl: 'https://atlas.internal/', fetchImpl: geoFetch(), historique: hist });
  assert.equal(second.ok, true);
  assert.notEqual(second.relance, true, 'la nouvelle demande ouvre un dossier, pas une relance du dossier précédent');
  assert.equal(second.scenario, 'sante');
  assert.equal(second.dept, '08');
  assert.equal(second.dossier.dept, '08');
  const d2 = extraireDossier([{ role: 'assistant', content: second.texte }]);
  assert.equal(d2.scenario, 'sante');
  assert.equal(d2.dept, '08');
  assert.match(second.texte, /Maison de santé — Ardennes \(08\)/);
  assert.equal(first.dossier.criteres.popMin, null, 'aucun seuil de population ajouté quand il n’est pas demandé');
  assert.doesNotMatch(first.texte, /population ≥ 8\s000/);
  assert.equal(second.action?.action, 'dossier');
  assert.ok(second.action.communes.some((c) => c.contour && c.contour.length >= 4), 'limites communales posées sur la carte');
  assert.ok(second.action.points.some((p) => p.kind === 'commune'));
});

const marqueur = (d) => `<!--ATLAS-DOSSIER:${Buffer.from(JSON.stringify(d), 'utf8').toString('base64')}-->`;
const histDossier = (d) => [{ role: 'assistant', content: marqueur(d) }];
const osrmFetch = async (url) => {
  const u = String(url);
  if (u.includes('www.data.gouv.fr/api/1/dataservices')) {
    if (/itineraire/i.test(u)) return Response.json({ data: [{ title: 'API Géoplateforme - Calcul d’itinéraire', base_api_url: 'https://nav.exemple.test/navigation', business_documentation_url: 'https://docs.exemple.test/nav' }] });
    return Response.json({ data: [] });
  }
  if (u.includes('nav.exemple.test/navigation/getcapabilities')) {
    return Response.json({ operations: [{ id: 'route', description: 'calcul d’itinéraire', url: '/route?' }], resources: [{ id: 'test-engine', availableOperations: [{ id: 'route', availableParameters: [{ id: 'profile', values: ['car', 'pedestrian'], defaultValue: 'car' }] }] }] });
  }
  if (u.includes('docs.exemple.test/nav')) return new Response('<html><body><a href="/navigation/itineraire">Itinéraire</a></body></html>', { headers: { 'Content-Type': 'text/html' } });
  if (u.includes('/table/v1/')) {
    const coords = u.split('/table/v1/')[1].split('?')[0].split('/').slice(1).join('/');
    const n = coords.split(';').length;
    const distances = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 0 : (Math.abs(i - j) + 1) * 4000)));
    const durations = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 0 : (Math.abs(i - j) + 1) * 300)));
    return Response.json({ code: 'Ok', distances, durations });
  }
  if (u.includes('geo.api.gouv.fr/communes')) return Response.json([]);
  throw new Error(`réseau inattendu : ${u}`);
};

test('étape 66 — relances tournée : 3 arrêts, population > 20 000 (Garches sort), ordre et temps redonnés', async () => {
  const centre = (lon, lat) => ({ lon, lat });
  const dossier = {
    v: 1, scenario: 'tournee', dept: '92', deptLabel: 'Hauts-de-Seine (92)', consult: '2026-12-24',
    criteres: { popMin: 15000, maxPharma: 10, maxDurationMin: 120, nStops: 4 },
    depart: { code: '92022', nom: 'Chaville', centre: centre(2.19, 48.81) },
    candidats: [
      { code: '92022', nom: 'Chaville', population: 20400, pharmacies: 3, centre: centre(2.19, 48.81) },
      { code: '92033', nom: 'Garches', population: 17743, pharmacies: 4, centre: centre(2.18, 48.84) },
      { code: '92072', nom: 'Sèvres', population: 23500, pharmacies: 5, centre: centre(2.22, 48.82) },
      { code: '92048', nom: 'Meudon', population: 45000, pharmacies: 6, centre: centre(2.24, 48.81) },
      { code: '92075', nom: 'Vanves', population: 28000, pharmacies: 5, centre: centre(2.29, 48.82) },
      { code: '92012', nom: 'Boulogne-Billancourt', population: 120000, pharmacies: 8, centre: centre(2.25, 48.83) },
    ],
    picks: ['92048', '92072', '92075', '92012'], legs: [],
  };
  const out = await repondreDossierMetier('Réduis à 3 arrêts et garde les communes de plus de 20 000 habitants.', { env: {}, requestUrl: 'https://atlas.internal/', fetchImpl: osrmFetch, historique: histDossier(dossier) });
  assert.equal(out.relance, true);
  assert.equal(out.dossier.criteres.nStops, 3);
  assert.equal(out.dossier.criteres.popMin, 20000);
  assert.equal(out.dossier.picks.length, 3);
  assert.doesNotMatch(out.texte, /Garches/);
  assert.match(out.texte, /population > 20\s000/);
  assert.match(out.texte, /nombre d'arrêts ramené à 3/);
  assert.equal(out.action?.action, 'dossier');
  const ordre = await repondreDossierMetier("Donne-moi l'ordre de passage et le temps de trajet réel.", { env: {}, requestUrl: 'https://atlas.internal/', fetchImpl: osrmFetch, historique: histDossier(out.dossier) });
  assert.match(ordre.texte, /Ordre de passage optimisé et temps de trajet réel par tronçon/);
  assert.match(ordre.texte, /Total bouclé/);
  assert.doesNotMatch(ordre.texte, /aucun seuil reconnu/i);
});

test('étape 66 — relances implantation : communes qui passent classées par prix, concurrents de celle qui passe', async () => {
  const dossier = {
    v: 1, scenario: 'implantation', dept: '28', deptLabel: 'Eure-et-Loir (28)', naf: '10.71C', consult: '2026-12-24',
    criteres: { popMin: 8000, maxConcurrents: 2, dvfMax: 1500, maxMinutes: null },
    rows: [
      { commune: { code: '28085', nom: 'Châteaudun', population: 12830, centre: { lon: 1.34, lat: 48.07 } }, pop: 12830, total: 1, noms: [{ nom: 'Boulangerie A', siren: '111' }], dvfMedian: 1242, dvfVentes: 320, dvfAnnees: '2024-2025' },
      { commune: { code: '28229', nom: 'Mainvilliers', population: 10629, centre: { lon: 1.46, lat: 48.45 } }, pop: 10629, total: 1, noms: [{ nom: 'Boulangerie B', siren: '222' }], dvfMedian: 1400, dvfVentes: 259, dvfAnnees: '2024-2025' },
      { commune: { code: '28347', nom: 'Saint-Lubin-des-Joncherets', population: 4116, centre: { lon: 1.2, lat: 48.77 } }, pop: 4116, total: 1, noms: [{ nom: 'Boulangerie C', siren: '333' }], dvfMedian: 1552, dvfVentes: 72, dvfAnnees: '2024-2025' },
    ],
  };
  const prix = await repondreDossierMetier('Quelles communes passent, et laquelle est la moins chère au m² ?', { env: {}, requestUrl: 'https://atlas.internal/', fetchImpl: osrmFetch, historique: histDossier(dossier) });
  assert.match(prix.texte, /Communes qui passent tous les critères \(2\)/);
  assert.match(prix.texte, /Châteaudun \(1\s242\s€\/m²\)/);
  assert.match(prix.texte, /La moins chère au m² parmi celles qui passent\*\* : Châteaudun/);
  assert.doesNotMatch(prix.texte, /aucun seuil reconnu/i);
  const conc = await repondreDossierMetier('Montre-moi les concurrents de la commune qui passe.', { env: {}, requestUrl: 'https://atlas.internal/', fetchImpl: osrmFetch, historique: histDossier(dossier) });
  assert.match(conc.texte, /Concurrents NAF 10\.71C de la commune qui passe \(Châteaudun\)/);
  assert.match(conc.texte, /Boulangerie A — SIREN 111/);
});

test('étape 66 — relance M&A : deux meilleures comparées sur le prix au m² et la distance depuis Le Havre', async () => {
  const dossier = {
    v: 1, scenario: 'mna', dept: '76', deptLabel: 'Seine-Maritime (76)', naf: '81.22Z', consult: '2026-12-24',
    criteres: { dateMax: '2015-01-01', minEtab: 2, tranches: ['21', '22'] },
    cibles: [
      { rang: 1, siren: '100', nom: 'Alpha', trancheLabel: '20 à 49 salariés', dvfMedian: 1100, dvfVentes: 50, commune: { code: '76114', nom: 'Cléon', centre: { lon: 1.04, lat: 49.31 } } },
      { rang: 2, siren: '200', nom: 'Beta', trancheLabel: '20 à 49 salariés', dvfMedian: 1300, dvfVentes: 40, commune: { code: '76600', nom: 'Le Havre', centre: { lon: 0.11, lat: 49.49 } } },
      { rang: 3, siren: '300', nom: 'Gamma', trancheLabel: '20 à 49 salariés', dvfMedian: 900, dvfVentes: 30, commune: { code: '76400', nom: 'Fécamp', centre: { lon: 0.37, lat: 49.76 } } },
    ],
  };
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('geo.api.gouv.fr/communes')) return Response.json(dossier.cibles.map((c) => ({ nom: c.commune.nom, code: c.commune.code, centre: { type: 'Point', coordinates: [c.commune.centre.lon, c.commune.centre.lat] } })));
    throw new Error(`réseau inattendu : ${u}`);
  };
  const out = await repondreDossierMetier('Compare les deux meilleures sur le prix au m² et la distance au Havre.', { env: {}, requestUrl: 'https://atlas.internal/', fetchImpl, historique: histDossier(dossier) });
  assert.match(out.texte, /deux meilleures cibles comparées/);
  assert.match(out.texte, /distance à Le Havre/);
  assert.doesNotMatch(out.texte, /Alpha[^\n]*\n[^\n]*Gamma/);
  assert.doesNotMatch(out.texte, /Gamma/);
  assert.match(out.texte, /Alpha/);
  assert.match(out.texte, /Beta/);
  assert.match(out.texte, /Alpha est la moins chère au m² \(1\s100\s€\/m²\)/);
  assert.match(out.texte, /Beta est la plus proche de Le Havre/);
});

test('étape 66 — « communes autour » rend les voisines dans le rayon par défaut, classées', async () => {
  const point = (lon, lat) => ({ type: 'Point', coordinates: [lon, lat] });
  const communes = [
    { nom: 'Sedan', code: '08409', population: 16200, centre: point(4.94, 49.7) },
    { nom: 'Bazeilles', code: '08053', population: 2500, centre: point(4.97, 49.68) },
    { nom: 'Douzy', code: '08145', population: 2100, centre: point(5.03, 49.67) },
    { nom: 'Carignan', code: '08090', population: 3000, centre: point(5.17, 49.63) },
    { nom: 'Rethel', code: '08362', population: 7400, centre: point(4.36, 49.51) },
  ];
  const dossier = { v: 1, scenario: 'sante', dept: '08', deptLabel: 'Ardennes (08)', consult: '2026-12-24', criteres: { popMin: 15000, dvfMax: 1300, generaliste: true }, rows: [{ code: '08409', nom: 'Sedan', centre: { lon: 4.94, lat: 49.7 }, pop: 16200, dvfMedian: 1100, dvfVentes: 120, riskEvenements: 3, riskCellules: 1, finessEtablissements: 2, centres: 1, centresGeneralistes: 1 }] };
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('geo.api.gouv.fr/communes')) return Response.json(communes);
    throw new Error(`réseau inattendu : ${u}`);
  };
  const out = await repondreDossierMetier('Compare Sedan et les communes autour', { env, requestUrl: 'https://atlas.internal/', fetchImpl, historique: histDossier(dossier) });
  assert.equal(out.relance, true);
  assert.equal(out.dossier.criteres.rayonKm, 20);
  assert.equal(out.dossier.criteres.autourDe, 'Sedan');
  assert.ok(out.dossier.rows.length >= 4, 'voisines ajoutées');
  assert.equal(out.dossier.rows[0].nom, 'Sedan');
  assert.ok(out.dossier.rows.some((r) => r.nom === 'Bazeilles'));
  assert.ok(out.dossier.rows.some((r) => r.nom === 'Rethel') === false, 'Rethel à plus de 20 km reste hors rayon');
  assert.match(out.texte, /rayon par défaut de 20 km autour de Sedan/);
  assert.ok(out.action.communes.length >= 4);
});

test('étape 66 — « métropole grenobloise » résolue en EPCI (Grenoble-Alpes-Métropole, 38) sans liste figée', async () => {
  const seen = [];
  const fetchImpl = async (url) => {
    const u = String(url); seen.push(u);
    if (u.includes('geo.api.gouv.fr/departements')) return Response.json([{ nom: 'Isère', code: '38' }]);
    if (u.includes('geo.api.gouv.fr/communes?nom=grenobl')) return Response.json([{ nom: 'Grenoble', code: '38185', codeDepartement: '38', codeEpci: '200040715', centre: { type: 'Point', coordinates: [5.72, 45.18] }, population: 158000 }]);
    if (u.includes('geo.api.gouv.fr/epcis/200040715/communes')) return Response.json([
      { nom: 'Grenoble', code: '38185', population: 158000, centre: { type: 'Point', coordinates: [5.72, 45.18] } },
      { nom: 'Échirolles', code: '38151', population: 37000, centre: { type: 'Point', coordinates: [5.71, 45.14] } },
    ]);
    if (u.includes('geo.api.gouv.fr/epcis/200040715')) return Response.json({ nom: 'Grenoble-Alpes-Métropole', code: '200040715' });
    if (u.includes('recherche-entreprises.api.gouv.fr')) return Response.json({ total_results: 1, results: [{ siren: '900000001', nom_complet: 'Transports des Alpes', tranche_effectif_salarie: '12', siege: { commune: '38185', libelle_commune: 'Grenoble', departement: '38', date_creation: '2001-01-01', adresse: '1 rue des Alpes 38000 Grenoble', coordonnees: '45.18,5.72' }, matching_etablissements: [{ commune: '38185', libelle_commune: 'Grenoble', siret: '90000000100011' }], nombre_etablissements_ouverts: 2 }] });
    throw new Error(`réseau inattendu : ${u}`);
  };
  const out = await repondreDossierMetier('Prospection de transporteurs de la métropole grenobloise (logiciel de gestion de flotte).', { env: {}, requestUrl: 'https://atlas.internal/', fetchImpl });
  assert.equal(out.ok, true);
  assert.equal(out.scenario, 'prospection');
  assert.equal(out.dept, '38');
  assert.match(out.texte, /Grenoble-Alpes-Métropole \(38\)/);
  assert.match(out.texte, /EPCI 200040715/);
  assert.match(out.texte, /Transports des Alpes/);
  assert.ok(seen.some((u) => u.includes('recherche-entreprises') && u.includes('epci=200040715')), 'la requête entreprises est filtrée sur l’EPCI');
  assert.ok(out.action.communes.length >= 1);
});

test('étape 66 — « moins de 30 min de l’A10 » n’est pas remplacé par Orléans, « 3 000 m² » est noté non mesuré', async () => {
  const p = (lon, lat) => ({ type: 'Point', coordinates: [lon, lat] });
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('geo.api.gouv.fr/departements')) return Response.json([{ nom: 'Loiret', code: '45' }]);
    if (u.includes('codeDepartement=45')) return Response.json([
      { nom: 'Orléans', code: '45234', population: 116000, centre: p(1.9, 47.9), contour: { type: 'Polygon', coordinates: [[[1.88, 47.88], [1.92, 47.88], [1.92, 47.92], [1.88, 47.92], [1.88, 47.88]]] } },
      { nom: 'Fleury-les-Aubrais', code: '45147', population: 21804, centre: p(1.92, 47.93), contour: { type: 'Polygon', coordinates: [[[1.9, 47.92], [1.94, 47.92], [1.94, 47.95], [1.9, 47.95], [1.9, 47.92]]] } },
      { nom: 'Villemandeur', code: '45338', population: 7078, centre: p(2.72, 47.99), contour: { type: 'Polygon', coordinates: [[[2.7, 47.97], [2.74, 47.97], [2.74, 48.01], [2.7, 48.01], [2.7, 47.97]]] } },
    ]);
    if (/itineraire|route|nav\.|data\.gouv\.fr/.test(u)) throw new Error(`aucun trajet routier attendu pour l’A10 : ${u}`);
    throw new Error(`réseau inattendu : ${u}`);
  };
  const out = await repondreDossierMetier("Je cherche un entrepôt logistique autour d'Orléans (45), à moins de 30 min de l'A10, surface de 3 000 m².", { env, requestUrl: 'https://atlas.internal/', fetchImpl });
  assert.equal(out.scenario, 'logistique');
  assert.equal(out.dossier.criteres.refAutoroute, 'A10');
  assert.equal(out.dossier.criteres.refNom, 'A10');
  assert.equal(out.dossier.criteres.surfaceM2, 3000);
  assert.ok(out.dossier.rows.every((r) => r.accessMin === null), 'aucun temps vers Orléans substitué');
  assert.match(out.texte, /Accès à A10 (\*\* : non mesuré|\(isochrone routière réelle, 30 min\))/);
  assert.match(out.texte, /aucun pôle communal n’est substitué à A10/);
  assert.doesNotMatch(out.texte, /Accessibilité routière → Orléans/);
  assert.match(out.texte, /Surface de 3\s000 m² demandée\*\* : mesurée sur le parcellaire cadastral Etalab/);
  assert.match(out.texte, /cadastre\.data\.gouv\.fr/);
  assert.match(out.texte, /apicarto\.ign\.fr\/api\/gpu\/zone-urba/);
  assert.ok(out.dossier.rows.length >= 2, 'les communes autour d’Orléans sont comparées');
  assert.equal(out.action?.action, 'dossier');
});

test('étape 66 — relance logistique : seuils population et accès lus (déjà couverts le cas échéant), surface notée', async () => {
  const dossier = {
    v: 1, scenario: 'logistique', dept: '45', deptLabel: 'Loiret (45)', consult: '2026-12-24',
    criteres: { popMin: 20000, maxAccessMin: 30, refNom: 'Orléans', refAutoroute: null, surfaceM2: null },
    rows: [
      { code: '45234', nom: 'Orléans', centre: { lon: 1.9, lat: 47.9 }, pop: 116000, dvfMedian: 2100, dvfVentes: 500, riskEvenements: 10, riskCellules: 2, accessMin: 0, accessKm: 0 },
      { code: '45147', nom: 'Fleury-les-Aubrais', centre: { lon: 1.92, lat: 47.93 }, pop: 21804, dvfMedian: 1700, dvfVentes: 300, riskEvenements: 4, riskCellules: 1, accessMin: 9, accessKm: 3.2 },
      { code: '45338', nom: 'Villemandeur', centre: { lon: 2.72, lat: 47.99 }, pop: 7078, dvfMedian: 1600, dvfVentes: 100, riskEvenements: 2, riskCellules: 1, accessMin: 74, accessKm: 109.7 },
    ],
  };
  const out = await repondreDossierMetier('Ajoute plus de 15 000 habitants, une surface de 3 000 m² et un accès de 30 min maximum.', { env: {}, requestUrl: 'https://atlas.internal/', fetchImpl: osrmFetch, historique: histDossier(dossier) });
  assert.equal(out.relance, true);
  assert.equal(out.dossier.criteres.surfaceM2, 3000);
  assert.equal(out.dossier.criteres.popMin, 20000);
  assert.equal(out.dossier.criteres.maxAccessMin, 30);
  assert.match(out.texte, /seuil population > 15\s000 hab\. déjà couvert par le seuil du dossier/);
  assert.match(out.texte, /accès ≤ 30 min déjà couvert par le seuil du dossier/);
  assert.match(out.texte, /Surface de 3\s000 m² demandée/);
  assert.match(out.texte, /non mesurée/);
});

test('étape 66 — API Recherche d’Entreprises en 429 : nouvel essai espacé avant tout repli', async () => {
  let raeCalls = 0;
  let proxyCalls = 0;
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('geo.api.gouv.fr/departements')) return Response.json([{ nom: 'Isère', code: '38' }]);
    if (u.includes('geo.api.gouv.fr/communes')) return Response.json([{ nom: 'Grenoble', code: '38185', population: 158000, centre: { type: 'Point', coordinates: [5.72, 45.18] } }]);
    if (u.includes('recherche-entreprises.api.gouv.fr')) {
      raeCalls += 1;
      if (raeCalls === 1) return new Response('{"erreur":"trop de requêtes"}', { status: 429 });
      return Response.json({ total_results: 1, results: [{ siren: '900000002', nom_complet: 'Transports du Vercors', tranche_effectif_salarie: '12', siege: { commune: '38185', libelle_commune: 'Grenoble', departement: '38', date_creation: '2002-01-01' }, nombre_etablissements_ouverts: 2 }] });
    }
    if (/translate\.goog|jina\.ai|microlink/.test(u)) { proxyCalls += 1; throw new Error('repli interdit après un nouvel essai réussi'); }
    throw new Error(`réseau inattendu : ${u}`);
  };
  const out = await repondreDossierMetier('Prospection de transporteurs en Isère (38).', { env: {}, requestUrl: 'https://atlas.internal/', fetchImpl });
  assert.equal(out.ok, true);
  assert.equal(raeCalls, 2, 'un nouvel essai espacé après le 429');
  assert.equal(proxyCalls, 0, 'aucun repli miroir quand le nouvel essai direct réussit');
  assert.match(out.texte, /Transports du Vercors/);
  assert.doesNotMatch(out.texte, /HTTP 429/);
});

test('étape 66 — relance prospection : les 20 plus gros avec leur adresse', async () => {
  const resultats = Array.from({ length: 30 }, (_, i) => ({
    siren: String(100000000 + i), nom: `Transport ${i + 1}`, code: '38185', commune: 'Grenoble', centre: { lon: 5.72, lat: 45.18 },
    tranche: i < 5 ? '53' : i < 12 ? '41' : '12', trancheLabel: i < 5 ? '10 000 salariés et plus' : i < 12 ? '500 à 999 salariés' : '20 à 49 salariés',
  }));
  const dossier = { v: 1, scenario: 'prospection', dept: '38', deptLabel: 'Isère (38)', naf: '49.41A', consult: '2026-12-24', criteres: { tranches: ['11', '12'] }, resultats, total: 30 };
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('recherche-entreprises.api.gouv.fr')) {
      return Response.json({ total_results: 30, results: resultats.map((r) => ({ siren: r.siren, nom_complet: r.nom, tranche_effectif_salarie: r.tranche, siege: { commune: r.code, libelle_commune: r.commune, adresse: `${r.nom}, 12 rue des Camions, 38000 Grenoble` } })) });
    }
    throw new Error(`réseau inattendu : ${u}`);
  };
  const out = await repondreDossierMetier('Donne-moi les 20 plus gros avec leur adresse.', { env: {}, requestUrl: 'https://atlas.internal/', fetchImpl, historique: histDossier(dossier) });
  assert.match(out.texte, /Les 20 plus gros employeurs du filtre/);
  assert.equal((out.texte.match(/\| \d+ \| Transport/g) || []).length, 20);
  assert.match(out.texte, /Adresse/);
  assert.match(out.texte, /12 rue des Camions, 38000 Grenoble/);
  assert.match(out.texte, /\| 1 \| Transport 1 \|/);
  assert.doesNotMatch(out.texte, /Transport 30/);
  assert.equal(out.action?.action, 'dossier', 'la relance des 20 plus gros repose la carte');
  assert.ok(out.action.points.length >= 20);
  assert.ok(out.dossier.resultats.every((r) => r.centre), 'les centres des communes sont conservés depuis le dossier');
});
