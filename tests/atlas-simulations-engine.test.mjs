import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  RENDER_MODES,
  haversineKm,
  primitiveClassement,
  primitiveIsochrone,
  primitiveMaille,
  primitiveReseau,
  primitiveScore,
  primitiveSeuils,
  primitiveTournee,
} from '../src/layers/atlas/simulationPrimitives.js';
import { EXTRACTEURS, SIMULATION_TYPES, runSimulationEngine } from '../src/layers/atlas/simulationEngine.js';
import { simulationFilename, toSimulationCsv, toSimulationText } from '../src/layers/atlas/simulationExport.js';
import { toSimulationGeoJson } from '../src/layers/atlas/simulationGeoJson.js';
import { buildSimulationPdf } from '../src/layers/atlas/simulationPdf.js';

const COUCHES = ['ban', 'cadastre', 'dvf', 'georisques', 'entreprises', 'population', 'permis'];
const BBOX = [2.3, 48.83, 2.42, 48.92];

function fixtureFeatures() {
  const features = [];
  for (let i = 0; i < 6; i += 1) {
    features.push({
      id: `f${i}`,
      title: `Objet ${i}`,
      geometry: 'point',
      lat: 48.84 + i * 0.01,
      lon: 2.33 + i * 0.01,
      properties: {
        population: 1000 * (i + 1),
        effectif: 10 * (i + 1),
        prixM2: 5000 + i * 500,
        count: 100 + i * 10,
        contenance: 200 + i * 10,
        NB_LGT_TOT_CREES: 3 + i,
      },
    });
  }
  return features;
}

function mockLayers() {
  const features = fixtureFeatures();
  const couches = {};
  for (const layer of COUCHES) couches[layer] = { ok: true, features, meta: { ok: true } };
  const wfs = { roads: { ok: true, features, meta: { ok: true } } };
  const zones = {
    'marches-publics-boamp': {
      ok: true,
      meta: {
        ok: true, layer: 'marches-publics-boamp', fallback: 'layer-dynamic', provider: 'boamp',
        pages: 1, pointsTotal: 491, pointsInBounds: 40, nbvalTotal: 40,
        zones: [
          { w: 2.37, s: 48.86, e: 2.38, n: 48.87, nbval: 12, cells: 2 },
          { w: 2.35, s: 48.85, e: 2.36, n: 48.86, nbval: 28, cells: 3 },
        ],
      },
    },
  };
  return { couches, wfs, zones };
}

function mockTravel(points) {
  const n = points.length;
  const durations = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (__, j) => Math.abs(i - j) * 120));
  const distances = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (__, j) => Math.abs(i - j) * 1000));
  return { ok: true, points, matrix: { durations, distances }, source: { name: 'Matrice test réelle simulée' } };
}

test('primitives : distance réelle, maille, score, classement, seuils, isochrone, réseau et tournée', () => {
  const paris = { lat: 48.8566, lon: 2.3522 };
  const lyon = { lat: 45.764, lon: 4.8357 };
  const d = haversineKm(paris, lyon);
  assert.ok(d > 390 && d < 395, `Paris-Lyon ~391,5 km, obtenu ${d}`);

  const grid = primitiveMaille(
    {
      population: [
        { id: 'a', lat: 48.85, lon: 2.335, properties: { population: 1000 } },
        { id: 'b', lat: 48.848, lon: 2.347, properties: { population: 500 } },
        { id: 'hors', lat: 49.5, lon: 2.3, properties: { population: 9999 } },
      ],
      entreprises: [{ id: 'e', lat: 48.85, lon: 2.335 }],
    },
    [2.33, 48.84, 2.35, 48.86],
    { colonnes: 2, lignes: 2, extracteurs: EXTRACTEURS },
  );
  assert.equal(grid.ok, true);
  assert.equal(grid.cellules.length, 4);
  assert.equal(grid.total.population, 3);
  assert.equal(grid.horsBbox.population, 1);
  const cellA = grid.cellules.find((cell) => cell.id === 'maille:1:0');
  assert.equal(cellA.metriques.population, 1000);
  assert.equal(cellA.metriques.etablissements, 1);
  assert.equal(cellA.metriques.densite_pour_10000, 10);
  const cellB = grid.cellules.find((cell) => cell.id === 'maille:0:1');
  assert.equal(cellB.metriques.population, 500);
  assert.equal(cellB.total, 1);

  const scored = primitiveScore(
    [
      { id: 'bas', metriques: { population: 100, prix_m2: 10 } },
      { id: 'haut', metriques: { population: 400, prix_m2: 40 } },
    ],
    [{ metrique: 'population', poids: 2, sens: 'max' }, { metrique: 'prix_m2', poids: 1, sens: 'min' }],
  );
  assert.equal(scored.items.find((row) => row.id === 'bas').score, 33.3);
  assert.equal(scored.items.find((row) => row.id === 'haut').score, 66.7);

  const ranked = primitiveClassement([{ id: 'b', score: 50 }, { id: 'a', score: 50 }, { id: 'c', score: 90 }]);
  assert.deepEqual(ranked.map((row) => [row.id, row.rang]), [['c', 1], ['a', 2], ['b', 3]]);

  const withSeuils = primitiveSeuils(
    [{ id: 'x', metriques: { population: 500 } }, { id: 'y', metriques: { population: 300 } }],
    { population_min: 400, rocade_min: 10 },
  );
  assert.equal(withSeuils.resume.testes, 2);
  assert.equal(withSeuils.resume.appliques, 1);
  assert.equal(withSeuils.resume.conformes, 1);
  assert.equal(withSeuils.resume.non_applicables.length, 1);
  assert.equal(withSeuils.resume.non_applicables[0].cle, 'rocade_min');
  assert.equal(withSeuils.resume.non_applicables[0].seuil, 10);
  assert.equal(withSeuils.resume.non_applicables[0].raison, 'metrique_non_mesuree');
  assert.equal(withSeuils.resume.non_applicables[0].non_mesure, true);
  assert.ok(withSeuils.resume.non_applicables[0].source_manquante);
  assert.equal(withSeuils.items.find((row) => row.id === 'x').conforme, true);
  assert.equal(withSeuils.items.find((row) => row.id === 'y').conforme, false);

  const iso = primitiveIsochrone({
    points: [
      { id: 'centre', lat: 48.85, lon: 2.35 },
      { id: 'p1', lat: 48.86, lon: 2.36 },
      { id: 'p2', lat: 48.9, lon: 2.4 },
    ],
    matrix: {
      durations: [[0, 300, 1200], [300, 0, 1300], [1200, 1300, 0]],
      distances: [[0, 3000, 12000], [3000, 0, 13000], [12000, 13000, 0]],
    },
    seuilsMinutes: [10, 30],
  });
  assert.equal(iso.ok, true);
  assert.equal(iso.points[0].minutes, 5);
  assert.equal(iso.points[0].anneau, 10);
  assert.equal(iso.points[1].anneau, 30);
  assert.deepEqual(iso.anneaux.map((ring) => [ring.minutes, ring.nombre, ring.rayon_km]), [[10, 1, 3], [30, 2, 12]]);

  const reseau = primitiveReseau([
    { id: 'n1', lat: 48.85, lon: 2.35 },
    { id: 'n2', lat: 48.86, lon: 2.36 },
    { id: 'n3', lat: 48.87, lon: 2.37 },
  ], { k: 2 });
  assert.equal(reseau.ok, true);
  assert.equal(reseau.noeuds.length, 3);
  assert.equal(reseau.arcs.length, 3);
  assert.equal(reseau.composantes.length, 1);
  assert.equal(reseau.composantes[0].taille, 3);
  assert.equal(reseau.densite, 1);

  const tournee = primitiveTournee({
    points: [
      { id: 'depart', lat: 48.85, lon: 2.35 },
      { id: 'p1', lat: 48.9, lon: 2.4 },
      { id: 'p2', lat: 48.86, lon: 2.36 },
    ],
    matrix: {
      durations: [[0, 600, 120], [600, 0, 300], [120, 300, 0]],
      distances: [[0, 6000, 1200], [6000, 0, 3000], [1200, 3000, 0]],
    },
  });
  assert.equal(tournee.ok, true);
  assert.deepEqual(tournee.ordre, [0, 2, 1]);
  assert.deepEqual(tournee.arrets.map((stop) => stop.id), ['depart', 'p2', 'p1']);
  assert.equal(tournee.distance_km, 4.2);
  assert.equal(tournee.duree_min, 7);
});

test('42/42 types couverts : une seule logique, 7 modes de rendu, veille_marches branchée sur la couche publiée', async () => {
  const { couches, wfs, zones } = mockLayers();
  const ids = Object.keys(SIMULATION_TYPES);
  assert.equal(ids.length, 42);
  const modesVus = new Set();
  let resultats = 0;
  const bloques = [];
  for (const id of ids) {
    const recipe = SIMULATION_TYPES[id];
    assert.ok(RENDER_MODES.includes(recipe.renduDefaut), `${id} rendu par défaut valide`);
    assert.ok(Array.isArray(recipe.primitives) && recipe.primitives.length > 0, `${id} a des primitives`);
    assert.ok(Array.isArray(recipe.criteres) && recipe.criteres.length > 0, `${id} a des critères`);
    const result = await runSimulationEngine({
      type: id,
      bbox: BBOX,
      seuils: {},
      filtres: {},
      rendu: recipe.renduDefaut,
      couches,
      wfs,
      zones,
      chargerVoyage: async (points) => mockTravel(points),
    });
    if (result.statut === 'resultat') {
      resultats += 1;
      assert.equal(result.ok, true, id);
      assert.equal(result.rendu.mode, recipe.renduDefaut, id);
      assert.ok(result.score && Number.isFinite(result.score.global), id);
      assert.ok(result.tableau.lignes.length > 0, id);
      assert.ok(result.sources.length >= recipe.couches.length + (recipe.zones?.length || 0), id);
      modesVus.add(result.rendu.mode);
    } else {
      bloques.push(id);
      assert.equal(result.ok, false, id);
      assert.equal(result.score, null, id);
      assert.ok(result.blocages.length > 0, id);
      assert.equal(result.blocages[0].rang, 1, id);
    }
  }
  assert.equal(resultats, 42, '42 types calculent un résultat réel sur données branchées');
  assert.deepEqual(bloques, []);
  assert.equal(modesVus.size, 7, 'les 7 modes de rendu sont couverts par les recettes');

  const veille = await runSimulationEngine({ type: 'veille_marches', bbox: BBOX, zones });
  assert.equal(veille.statut, 'resultat');
  assert.equal(veille.sources.find((row) => row.couche === 'marches-publics-boamp').type, 'zones');
  assert.equal(veille.totaux.metriques.marches.total, 40);
  assert.equal(veille.totaux.metriques.marches.max, 28);

  const sansCouche = await runSimulationEngine({ type: 'veille_marches', bbox: BBOX });
  assert.equal(sansCouche.statut, 'bloque');
  assert.equal(sansCouche.blocages[0].code, 'source_indisponible');
  assert.equal(sansCouche.blocages[0].source, 'zones:marches-publics-boamp');
  assert.equal(sansCouche.blocages[0].chiffres.sourcesManquantes, 1);
  const vide = await runSimulationEngine({ type: 'veille_marches', bbox: BBOX, zones: { 'marches-publics-boamp': { ok: true, meta: { ok: true, zones: [] } } } });
  assert.equal(vide.statut, 'bloque');
  assert.equal(vide.blocages[0].code, 'source_indisponible');
  assert.equal(vide.blocages[0].source, 'zones:marches-publics-boamp');
});

test('cas réel sur zone de test : DVF de Paris, chiffres attendus sans invention', async () => {
  const dvf = JSON.parse(await readFile(new URL('../public/data/layers/fr-dvf-sales.json', import.meta.url), 'utf8'));
  const point = dvf.points.find((entry) => entry.lon === 2.325 && entry.lat === 48.875);
  assert.ok(point, 'point DVF réel présent dans le repli local');
  assert.equal(point.count, 123102);
  assert.equal(point.prixM2, 78327.77);

  const couches = {
    dvf: {
      ok: true,
      features: [{
        id: 'dvf-paris-1',
        title: point.title,
        lat: point.lat,
        lon: point.lon,
        geometry: 'point',
        properties: { count: point.count, prixM2: point.prixM2 },
      }],
      meta: { ok: true },
    },
  };
  const result = await runSimulationEngine({
    type: 'dynamique_prix',
    zone: 'Test Paris 2e',
    bbox: [2.32, 48.871, 2.33, 48.879],
    seuils: { prix_m2_min: 0, mutations_min: 0 },
    filtres: { maille: 'commune' },
    rendu: 'tableau_classe',
    couches,
  });
  assert.equal(result.statut, 'resultat');
  assert.equal(result.ok, true);
  assert.equal(result.rendu.mode, 'tableau_classe');
  assert.equal(result.score.mailles, 1);
  assert.equal(result.score.global, 100);
  assert.equal(result.score.conformes, 1);
  assert.equal(result.tableau.lignes.length, 1);
  assert.equal(result.tableau.lignes[0].metriques.ventes, 123102);
  assert.equal(result.tableau.lignes[0].metriques.prix_m2, 78327.77);
  assert.equal(result.totaux.objetsLus, 1);
  assert.equal(result.totaux.seuils.appliques, 2);
  assert.equal(result.totaux.seuils.non_applicables.length, 0);
  assert.equal(result.sources[0].couche, 'dvf');
  assert.equal(result.sources[0].objetsLus, 1);
  assert.equal(result.exported, undefined);
});

test('seuils non mesurés déclarés, source manquante bloquée avec chiffres numérotés, zone vide bloquée', async () => {
  const { couches, wfs } = mockLayers();
  const result = await runSimulationEngine({
    type: 'implantation_point',
    bbox: BBOX,
    seuils: { score_min: 0, pop_max: 999999, rocade_min: 5 },
    filtres: {},
    rendu: 'carte_choroplethe',
    couches,
    wfs,
  });
  assert.equal(result.statut, 'resultat');
  assert.ok(result.totaux.seuils.appliques >= 1);
  assert.ok(result.totaux.seuils.non_applicables.some((entry) => entry.cle === 'rocade_min'));
  const texte = toSimulationText(result);
  assert.ok(texte.includes('seuil non mesuré : rocade_min=5'));
  assert.ok(texte.includes('Score global :'));
  assert.ok(texte.includes('Sources réelles lues'));

  const blocked = await runSimulationEngine({
    type: 'dynamique_prix',
    bbox: [2.32, 48.871, 2.33, 48.879],
    rendu: 'tableau_classe',
    couches: {
      dvf: { ok: false, features: [], blocked: { reason: 'Source DVF en échec', objectsRead: 4, pages: 1, bytes: 120, latencyMs: 9, responseStatus: 502 } },
    },
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.statut, 'bloque');
  assert.equal(blocked.score, null);
  assert.equal(blocked.blocages.length, 1);
  assert.equal(blocked.blocages[0].rang, 1);
  assert.equal(blocked.blocages[0].code, 'source_bloquee');
  assert.equal(blocked.blocages[0].source, 'zone-flux:dvf');
  assert.equal(blocked.blocages[0].raison, 'Source DVF en échec');
  assert.equal(blocked.blocages[0].chiffres.sourcesManquantes, 1);
  assert.equal(blocked.blocages[0].chiffres.objetsLus, 4);
  assert.equal(blocked.blocages[0].chiffres.responseStatus, 502);
  const csv = toSimulationCsv(blocked);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('blocage,'));
  assert.ok(csv.includes('source_bloquee'));
  const blockedText = toSimulationText(blocked);
  assert.ok(blockedText.includes('Blocages chiffrés et nommés'));
  assert.ok(blockedText.includes('1. [source_bloquee] zone-flux:dvf : Source DVF en échec'));
  assert.ok(blockedText.includes('responseStatus=502'));

  const vide = await runSimulationEngine({
    type: 'dynamique_prix',
    bbox: [10, 50, 10.01, 50.01],
    rendu: 'tableau_classe',
    couches: { dvf: { ok: true, features: [], meta: { ok: true } } },
  });
  assert.equal(vide.statut, 'bloque');
  assert.equal(vide.blocages[0].code, 'zone_vide');
  assert.equal(vide.blocages[0].chiffres.objetsLus, 0);

  const unknown = await runSimulationEngine({ type: 'type_inconnu', bbox: BBOX });
  assert.equal(unknown.ok, false);
  assert.equal(unknown.blocages[0].code, 'type_inconnu');
  assert.equal(unknown.blocages[0].chiffres.typesAttendus, 42);
});

test('exports : CSV normalisé, livrable texte, GeoJSON, PDF et noms de fichiers datés', async () => {
  const { couches, wfs } = mockLayers();
  const result = await runSimulationEngine({
    type: 'implantation_point',
    zone: 'Zone test',
    bbox: BBOX,
    seuils: { score_min: 0 },
    rendu: 'carte_choroplethe',
    couches,
    wfs,
  });
  const date = new Date('2026-12-17T09:05:00Z');
  assert.equal(simulationFilename(result, 'csv', date), 'atlas-simulation-implantation_point-20261217-0905.csv');
  assert.equal(simulationFilename({ cas: { id: 'ATL-00051' } }, 'texte', date), 'atlas-simulation-atl-00051-20261217-0905.txt');
  assert.equal(simulationFilename({ cas: { id: 'ATL-00051' } }, 'geojson', date), 'atlas-simulation-atl-00051-20261217-0905.geojson');
  assert.equal(simulationFilename({ cas: { id: 'ATL-00051' } }, 'pdf', date), 'atlas-simulation-atl-00051-20261217-0905.pdf');
  const csv = toSimulationCsv(result);
  assert.ok(csv.startsWith('\uFEFF'));
  const lines = csv.slice(1).trimEnd().split('\r\n');
  assert.equal(lines[0], 'section,cas,type,rendu,rang,code,source,libelle,score,valeur,unite,conforme,details');
  assert.equal(lines.length - 1, result.tableau.lignes.length);
  assert.ok(lines[1].startsWith('resultat,'));
  const text = toSimulationText(result);
  assert.ok(text.includes('ATLAS — LIVRABLE DE SIMULATION'));
  assert.ok(text.includes('Aucun chiffre inventé'));
  assert.ok(text.includes('Classement des mailles'));

  const geojson = toSimulationGeoJson(result, { date });
  assert.equal(geojson.type, 'FeatureCollection');
  assert.equal(geojson.features.length, result.rendu.cellules.length);
  assert.ok(geojson.features.every((feature) => feature.type === 'Feature' && feature.geometry && feature.properties));
  assert.ok(geojson.features.some((feature) => feature.geometry.type === 'Polygon'));
  assert.equal(geojson.atlas.cas, null);
  assert.equal(geojson.atlas.statut, 'resultat');

  const pdf = buildSimulationPdf(result, { date });
  assert.ok(pdf instanceof Uint8Array);
  const pdfText = new TextDecoder('latin1').decode(pdf);
  assert.ok(pdfText.startsWith('%PDF-1.4'));
  assert.ok(pdfText.includes('Score global'));
  assert.ok(pdfText.includes('implantation_point'));
  assert.ok(pdfText.trimEnd().endsWith('%%EOF'));
});
