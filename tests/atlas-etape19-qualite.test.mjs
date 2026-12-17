import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { territoireScope } from '../src/layers/atlas/caseCatalogue.js';
import {
  QUALITE_ECHANTILLON_DEFAUT,
  agregerRapportQualite,
  generateurAleatoire,
  tirerEchantillonQualite,
} from '../src/layers/atlas/simulationQualite.js';
import { loadCaseCatalogue, resetCaseCatalogueCache } from '../scripts/atlas-case-catalogue.mjs';
import {
  QUALITE_ROUTE,
  simulationQualiteRoute,
} from '../scripts/atlas-simulation-qualite.mjs';

const publicDir = new URL('../public/', import.meta.url);
const offlineOptions = {
  fetchImpl: async () => { throw new Error('offline'); },
  clock: () => Date.UTC(2026, 11, 17, 9, 5),
};

function catalogueEnv() {
  return {
    ASSETS: {
      fetch: async (request) => {
        let url;
        try { url = new URL(request.url); } catch { return new Response('bad', { status: 400 }); }
        if (url.pathname.startsWith('/atlas/catalogue-cas/') || url.pathname.startsWith('/data/layers/') || url.pathname.startsWith('/data/atlas-zones/')) {
          try {
            const text = await readFile(new URL(`.${url.pathname}`, publicDir), 'utf8');
            return new Response(text, { headers: { 'Content-Type': 'application/json' } });
          } catch {
            return new Response('missing', { status: 404 });
          }
        }
        return new Response('not found', { status: 404 });
      },
    },
  };
}

test('territoireScope : France métropolitaine, DOM (codes 971–976) et étranger', () => {
  const cas = (territoire, territoire_code, niveau) => ({ territoire, territoire_code, simulation: { parametres: { niveau } } });
  assert.equal(territoireScope(cas("Département de l'Ain (01)", 'FR-DEP-01', 'departement')).scope, 'metropole');
  assert.equal(territoireScope(cas('Ville de Paris (75)', 'FR-DEP-75', 'departement')).scope, 'metropole');
  assert.equal(territoireScope(cas('Département de Mayotte (976)', 'FR-DOM-976', 'departement')).scope, 'dom');
  assert.equal(territoireScope(cas('Commune de Cayenne (97302)', 'FR-COM-97302', 'commune')).scope, 'dom');
  assert.equal(territoireScope(cas('Commune de Saint-Denis (97411)', 'FR-COM-97411', 'commune')).scope, 'dom');
  assert.equal(territoireScope(cas('Commune des Abymes (97101)', 'FR-COM-97101', 'commune')).scope, 'dom');
  const etranger = territoireScope(cas('Italie — Lombardie', 'INT-ITALIE-LOMBARDIE', 'region'));
  assert.equal(etranger.scope, 'etranger');
  assert.equal(etranger.pays, 'Italie');
  assert.equal(territoireScope(cas('Zone sans code', '', 'inconnu')).scope, 'inconnu');
});

test('échantillon qualité : reproductible, stratifié par territoire ou N cas par type', async () => {
  resetCaseCatalogueCache();
  const catalogue = await loadCaseCatalogue(catalogueEnv());
  assert.equal(catalogue.cases.length, 10000);
  const repartition = { metropole: 0, dom: 0, etranger: 0 };
  for (const item of catalogue.cases) repartition[territoireScope(item).scope] += 1;
  assert.deepEqual(repartition, { metropole: 6634, dom: 488, etranger: 2878 });

  const first = tirerEchantillonQualite(catalogue.cases, { seed: 20261217 });
  const second = tirerEchantillonQualite(catalogue.cases, { seed: 20261217 });
  const other = tirerEchantillonQualite(catalogue.cases, { seed: 42 });
  assert.equal(first.taille, QUALITE_ECHANTILLON_DEFAUT);
  assert.equal(first.taille, 1000);
  assert.equal(first.mode, 'stratifie_territoires');
  assert.deepEqual(first.selection.map((item) => item.id), second.selection.map((item) => item.id), 'même graine = même échantillon');
  assert.notDeepEqual(first.selection.map((item) => item.id), other.selection.map((item) => item.id));
  const counts = { metropole: 0, dom: 0, etranger: 0 };
  for (const item of first.selection) counts[territoireScope(item).scope] += 1;
  assert.equal(counts.metropole + counts.dom + counts.etranger, 1000);
  assert.ok(counts.metropole >= 100, `métropole ${counts.metropole}`);
  assert.ok(counts.dom >= 100, `DOM ${counts.dom}`);
  assert.ok(counts.etranger >= 100, `étranger ${counts.etranger}`);
  assert.deepEqual(first.parTerritoireEffectif, counts);

  const parType = tirerEchantillonQualite(catalogue.cases, { parType: 3, types: ['dynamique_prix', 'veille_marches'], seed: 5 });
  assert.equal(parType.mode, 'par_type');
  assert.equal(parType.taille, 6);
  assert.deepEqual(parType.parTypeEffectif, { dynamique_prix: 3, veille_marches: 3 });
  assert.ok(parType.selection.every((item) => ['dynamique_prix', 'veille_marches'].includes(item.simulation.type)));
  assert.equal(new Set(parType.selection.map((item) => item.id)).size, 6, 'aucun doublon');
  const rng = generateurAleatoire(1);
  assert.equal(rng(), generateurAleatoire(1)());
});

test('agrégation rapport qualité : réels, blocages par source, par code et par territoire', () => {
  const rows = [
    { id: 'A', type: 't1', scope: 'metropole', statut: 'resultat', blocages: [] },
    { id: 'B', type: 't1', scope: 'metropole', statut: 'bloque', blocages: [{ code: 'source_bloquee', source: 'zone-flux:dvf', raison: 'x' }] },
    { id: 'C', type: 't2', scope: 'dom', statut: 'resultat', blocages: [] },
    { id: 'D', type: 't2', scope: 'etranger', statut: 'bloque', blocages: [{ code: 'geocodage_zone_bloque', source: 'zone-travel:geocode', raison: 'y' }, { code: 'source_bloquee', source: 'zone-travel:geocode', raison: 'z' }] },
    { id: 'E', type: 't2', scope: 'etranger', statut: 'erreur', code: 'http_500', source: 'route', erreur: 'bug', blocages: [] },
  ];
  const rapport = agregerRapportQualite(rows, { seed: 9, mode: 'par_type', parType: 2, types: ['t1', 't2'], generatedAt: '2026-12-17T09:05:00.000Z' });
  assert.equal(rapport.ok, true);
  assert.equal(rapport.resultats.total, 5);
  assert.equal(rapport.resultats.reels, 2);
  assert.equal(rapport.resultats.bloques, 2);
  assert.equal(rapport.resultats.erreurs, 1);
  assert.equal(rapport.resultats.tauxReels, 40);
  assert.deepEqual(rapport.parTerritoire.metropole, { total: 2, reels: 1, bloques: 1, erreurs: 0, tauxReels: 50, tauxBloques: 50 });
  assert.equal(rapport.parType.t1.reels, 1);
  assert.equal(rapport.parType.t2.parTerritoire.etranger.bloques, 1);
  assert.equal(rapport.parType.t2.parTerritoire.etranger.erreurs, 1);
  const geocode = rapport.blocages.parSource.find((row) => row.source === 'zone-travel:geocode');
  assert.equal(geocode.cas, 1);
  assert.equal(geocode.occurrences, 2);
  assert.equal(geocode.codes.geocodage_zone_bloque, 1);
  assert.equal(geocode.codes.source_bloquee, 1);
  assert.equal(rapport.blocages.parSource.find((row) => row.source === 'route').cas, 1);
  assert.equal(rapport.blocages.parSource.length, 3);
  assert.ok(rapport.blocages.parCode.some((row) => row.code === 'geocodage_zone_bloque' && row.cas === 1));
  assert.equal(rapport.echantillon.taille, 5);
  assert.equal(rapport.generatedAt, '2026-12-17T09:05:00.000Z');
});

test('route HTTP qualité : échantillon par type, blocages nommés et paramètres validés', async () => {
  resetCaseCatalogueCache();
  const env = catalogueEnv();
  const call = (path, init = {}, options = { simulationOptions: offlineOptions, clock: () => Date.UTC(2026, 11, 17, 9, 5) }) => simulationQualiteRoute(new Request('https://sextant.test' + path, init), env, options);
  assert.equal(await simulationQualiteRoute(new Request('https://sextant.test/api/autre'), env), null);

  const response = await call(`${QUALITE_ROUTE}?parType=2&types=dynamique_prix,veille_marches&seed=7`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('Content-Type'), /^application\/json; charset=utf-8$/);
  assert.equal(response.headers.get('X-Atlas-Qualite-Echantillon'), '4');
  assert.equal(response.headers.get('X-Atlas-Qualite-Reels'), '0');
  assert.equal(response.headers.get('X-Atlas-Qualite-Bloques'), '4');
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.generatedAt, '2026-12-17T09:05:00.000Z');
  assert.equal(body.catalogue.total, 10000);
  assert.equal(body.catalogue.typesCouverts, 42);
  assert.equal(body.echantillon.taille, 4);
  assert.equal(body.echantillon.seed, undefined);
  assert.equal(body.echantillon.graine, '7');
  assert.equal(body.echantillon.mode, 'par_type');
  assert.equal(body.echantillon.parType, 2);
  assert.deepEqual(body.echantillon.parTypeEffectif, { dynamique_prix: 2, veille_marches: 2 });
  assert.equal(body.resultats.total, 4);
  assert.equal(body.resultats.reels, 0);
  assert.equal(body.resultats.bloques, 4);
  assert.equal(body.resultats.erreurs, 0);
  assert.deepEqual(Object.keys(body.parType).sort(), ['dynamique_prix', 'veille_marches']);
  assert.equal(body.parType.dynamique_prix.total, 2);
  assert.equal(body.parType.veille_marches.total, 2);
  const totalTerritoires = Object.values(body.parTerritoire).reduce((sum, row) => sum + row.total, 0);
  assert.equal(totalTerritoires, 4);
  assert.ok(body.blocages.parSource.some((row) => row.source === 'zone-travel:geocode' && row.cas >= 1));
  assert.ok(body.blocages.parCode.some((row) => row.code === 'geocodage_zone_bloque'));
  assert.ok(body.note.includes('aucun résultat inventé'));

  const badMethod = await call(QUALITE_ROUTE, { method: 'POST' });
  assert.equal(badMethod.status, 405);
  const badFormat = await call(`${QUALITE_ROUTE}?format=csv`);
  assert.equal(badFormat.status, 400);
  const badType = await call(`${QUALITE_ROUTE}?types=inconnu`);
  assert.equal(badType.status, 400);
  assert.match((await badType.json()).error, /types inconnus/);
  const badParType = await call(`${QUALITE_ROUTE}?parType=0`);
  assert.equal(badParType.status, 400);
  const badSample = await call(`${QUALITE_ROUTE}?sample=-1`);
  assert.equal(badSample.status, 400);
});
