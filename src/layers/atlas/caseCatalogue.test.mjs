import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CASE_CATALOGUE_MAX_PAGE_SIZE,
  CASE_CATALOGUE_PAGE_SIZE,
  CASE_CSV_COLUMNS,
  caseCsvFilename,
  caseCsvRow,
  caseHaystack,
  caseKey,
  catalogueFacets,
  csvEscape,
  filterCases,
  matchesCase,
  normalizeCatalogueFilters,
  normalizeText,
  paginateCases,
  toCatalogueCsv,
} from './caseCatalogue.js';

const index = {
  families: [
    { id: 'commerce', label: 'Commerce et distribution', count: 1 },
    { id: 'immobilier', label: 'Immobilier et construction', count: 1 },
  ],
  sectors: [
    { label: 'Boulangerie-pâtisserie', famille: 'Commerce et distribution', count: 1 },
    { label: 'Promotion immobilière', famille: 'Immobilier et construction', count: 1 },
  ],
  simulationTypes: [
    { id: 'isochrones_acces', label: "Isochrones d'accessibilité", rendus: ['isochrones'], count: 1 },
    { id: 'dynamique_prix', label: 'Dynamique des prix', rendus: ['carte_choroplethe'], count: 1 },
  ],
  sources: [
    { id: 'dvf', nom: 'DVF', libelle: 'Demandes de valeurs foncières', statut: 'présent', portee: 'France', count: 1 },
    { id: 'osm', nom: 'OSM/WFS', libelle: 'OpenStreetMap et WFS', statut: 'présent', portee: 'Monde', count: 1 },
  ],
};

const caseA = {
  id: 'ATL-00001',
  famille: 'Commerce et distribution',
  secteur: 'Boulangerie-pâtisserie',
  client: 'Président d’une coopérative de boulangers',
  decision: "Où implanter un nouveau point de vente dans le département de l'Ain (01) ?",
  sortie: 'palmarès de communes (carte choroplèthe).',
  sources: ['DVF', 'BAN', 'SIRENE'],
  pourquoi_pas_maps: 'Google Maps affiche des lieux, mais ne croise pas DVF, BAN et SIRENE.',
  livrable: 'Note de ciblage.',
  prix_indicatif: '2 100 € HT',
  territoire: "Département de l'Ain (01)",
  territoire_code: 'FR-DEP-01',
  methode: "Isochrones d'accessibilité",
  simulation: {
    type: 'isochrones_acces',
    parametres: {
      zone: "Département de l'Ain (01)",
      niveau: 'departement',
      critere_score: 'score d’accessibilité depuis les pôles de boulangerie-pâtisserie',
      seuils: { rayon_km: 12, population_min: 4000 },
      filtres: { activite: 'boulangerie-pâtisserie', taille: 'TPE 1 à 19 salariés', maille: 'commune', periode: '2021-2026' },
      rendu: 'isochrones',
    },
  },
};

const caseB = {
  ...caseA,
  id: 'ATL-00002',
  famille: 'Immobilier et construction',
  secteur: 'Promotion immobilière',
  decision: 'Quels fonciers prioriser en Lombardie ?',
  sources: ['OSM/WFS', 'Actualités', 'Trajets'],
  territoire: 'Italie — Lombardie',
  territoire_code: 'INT-ITALIE-LOMBARDIE',
  methode: 'Dynamique des prix',
  simulation: {
    type: 'dynamique_prix',
    parametres: {
      ...caseA.simulation.parametres,
      zone: 'Italie — Lombardie',
      niveau: 'region',
      critere_score: 'évolution des prix fonciers par zone',
      rendu: 'carte_choroplethe',
    },
  },
};

test('normalizeText et caseKey : accents, casse et clé secteur + décision + territoire + méthode', () => {
  assert.equal(normalizeText('  ÉcoLE  '), 'ecole');
  assert.equal(normalizeText('Boulangerie-pâtisserie'), 'boulangerie-patisserie');
  const key1 = caseKey(caseA);
  const key2 = caseKey({ ...caseA, famille: 'Autre', id: 'ATL-99999' });
  assert.equal(key1, key2, 'la clé ignore id et famille');
  assert.match(key1, /^boulangerie-patisserie\|.*\|departement de l'ain \(01\)\|isochrones d'accessibilite$/);
  assert.notEqual(key1, caseKey({ ...caseA, territoire: 'Italie — Lombardie' }));
  assert.notEqual(key1, caseKey({ ...caseA, methode: "Dynamique des prix" }));
  const fallback = caseKey({ secteur: 'S', decision: 'D', simulation: { type: 'T', parametres: { zone: 'Z' } } });
  assert.equal(fallback, 's|d|z|t');
});

test('normalizeCatalogueFilters lit URLSearchParams ou objet et borne les valeurs texte', () => {
  const fromParams = normalizeCatalogueFilters(new URLSearchParams({
    q: '  boulangerie ',
    famille: 'Commerce et distribution',
    secteur: 'Boulangerie-pâtisserie',
    type: 'isochrones_acces',
    source: 'DVF',
  }));
  assert.deepEqual(fromParams, {
    q: 'boulangerie',
    famille: 'Commerce et distribution',
    secteur: 'Boulangerie-pâtisserie',
    type: 'isochrones_acces',
    source: 'DVF',
  });
  assert.deepEqual(normalizeCatalogueFilters({}), { q: '', famille: '', secteur: '', type: '', source: '' });
  assert.equal(normalizeCatalogueFilters({ q: '  x  ' }).q, 'x');
});

test('caseHaystack inclut tous les champs lisibles et les paramètres de simulation', () => {
  const hay = caseHaystack(caseA);
  for (const needle of ['atl-00001', 'boulangerie-patisserie', 'cooperative', "ain (01)", 'isochrones', 'rayon_km', '2021-2026']) {
    assert.ok(hay.includes(needle), `haystack contient ${needle}`);
  }
  assert.equal(caseHaystack(caseA), hay, 'même résultat en cache');
});

test('matchesCase et filterCases : recherche accent-insensible, filtres alias id/libellé et ET logique', () => {
  assert.equal(matchesCase(caseA, { q: 'boulangerie-pâtisserie' }, index), true);
  assert.equal(matchesCase(caseA, { q: 'BOULANGERIE PATISSERIE' }, index), true);
  assert.equal(matchesCase(caseA, { q: 'lombardie' }, index), false);
  assert.equal(matchesCase(caseA, { famille: 'commerce' }, index), true);
  assert.equal(matchesCase(caseA, { famille: 'Commerce et distribution' }, index), true);
  assert.equal(matchesCase(caseA, { secteur: 'boulangerie-pâtisserie' }, index), true);
  assert.equal(matchesCase(caseA, { type: 'isochrones_acces' }, index), true);
  assert.equal(matchesCase(caseA, { type: "Isochrones d'accessibilité" }, index), true);
  assert.equal(matchesCase(caseA, { type: 'isochrones_acces', source: 'dvf' }, index), true);
  assert.equal(matchesCase(caseA, { source: 'Demandes de valeurs foncières' }, index), true);
  assert.equal(matchesCase(caseA, { source: 'DVF' }, index), true);
  assert.equal(matchesCase(caseA, { famille: 'Immobilier et construction' }, index), false);
  assert.equal(matchesCase(caseA, { source: 'OSM/WFS' }, index), false);
  assert.equal(matchesCase(caseA, { type: 'isochrones_acces', famille: 'Immobilier et construction' }, index), false);

  const all = [caseA, caseB];
  assert.equal(filterCases(all, {}, index), all);
  assert.deepEqual(filterCases(all, { famille: 'Immobilier et construction' }, index).map((c) => c.id), ['ATL-00002']);
  assert.deepEqual(filterCases(all, { type: 'isochrones_acces' }, index).map((c) => c.id), ['ATL-00001']);
  assert.deepEqual(filterCases(all, { q: 'lombardie' }, index).map((c) => c.id), ['ATL-00002']);
  assert.deepEqual(filterCases(all, { q: 'inexistant' }, index), []);
});

test('paginateCases borne page et limite sans jamais dépasser MAX_PAGE_SIZE', () => {
  const rows = Array.from({ length: 95 }, (_, i) => ({ id: i + 1 }));
  const p1 = paginateCases(rows, { page: 1, limit: 20 });
  assert.equal(p1.cases.length, 20);
  assert.equal(p1.pages, 5);
  assert.equal(p1.total, 95);
  assert.equal(p1.start, 0);
  assert.equal(p1.end, 20);
  const last = paginateCases(rows, { page: 5, limit: 20 });
  assert.equal(last.cases.length, 15);
  assert.equal(last.page, 5);
  const clamped = paginateCases(rows, { page: 999, limit: 20 });
  assert.equal(clamped.page, 5);
  assert.equal(clamped.cases.length, 15);
  const huge = paginateCases(rows, { page: '2', limit: 100000 });
  assert.equal(huge.limit, CASE_CATALOGUE_MAX_PAGE_SIZE);
  assert.equal(huge.page, 1);
  assert.equal(huge.pages, 1);
  assert.equal(huge.cases.length, 95);
  const fallback = paginateCases(rows, {});
  assert.equal(fallback.limit, CASE_CATALOGUE_PAGE_SIZE);
  const zero = paginateCases(rows, { page: 1, limit: 0 });
  assert.equal(zero.cases.length, 0);
  assert.equal(zero.pages, 1);
  assert.equal(paginateCases(null).cases.length, 0);
});

test('csvEscape et toCatalogueCsv : RFC 4180, BOM UTF-8, CRLF et colonnes complètes', () => {
  assert.equal(csvEscape('simple'), 'simple');
  assert.equal(csvEscape('a,b'), '"a,b"');
  assert.equal(csvEscape('a"b'), '"a""b"');
  assert.equal(csvEscape('a\nb'), '"a\nb"');
  assert.equal(csvEscape(null), '');
  const csv = toCatalogueCsv([caseA, caseB], index);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.endsWith('\r\n'));
  const lines = csv.slice(1).split('\r\n');
  assert.equal(lines[0], CASE_CSV_COLUMNS.join(','));
  assert.equal(lines.length, 4, 'en-tête + 2 lignes + ligne vide finale');
  const row = caseCsvRow(caseA, index);
  assert.equal(row.length, CASE_CSV_COLUMNS.length);
  assert.equal(row[CASE_CSV_COLUMNS.indexOf('sources')], 'Demandes de valeurs foncières ; BAN ; SIRENE');
  assert.equal(row[CASE_CSV_COLUMNS.indexOf('simulation_libelle')], "Isochrones d'accessibilité");
  assert.equal(row[CASE_CSV_COLUMNS.indexOf('simulation_rendu')], 'isochrones');
  assert.match(row[CASE_CSV_COLUMNS.indexOf('simulation_seuils')], /"rayon_km":12/);
  assert.match(caseCsvFilename(new Date('2026-12-17T09:05:00Z')), /^atlas-cas-10000-20261217-0905\.csv$/);
  assert.match(caseCsvFilename(new Date('invalid')), /^atlas-cas-10000-\d{8}-\d{4}\.csv$/);
});

test('catalogueFacets recopie les facettes de l’index', () => {
  const facets = catalogueFacets(index);
  assert.deepEqual(facets.families, index.families);
  assert.deepEqual(facets.sectors, index.sectors);
  assert.deepEqual(facets.simulationTypes, index.simulationTypes);
  assert.deepEqual(facets.sources, index.sources);
  assert.equal(catalogueFacets(null).families.length, 0);
});
