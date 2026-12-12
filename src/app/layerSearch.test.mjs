import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createLayerSearch, emptyLayerReason, fold } from './layerSearch.js';

const index = {
  version: 'layer-search/1',
  layers: [
    {
      id: 'nuclear',
      noms: { en: 'Nuclear', fr: 'Centrales nucléaires' },
      theme: 'energie',
      pays: null,
      couverture: 'Le monde entier.',
      variables: ['centrales', 'nucléaires', 'capacité', 'pays'],
      donnees: { disponible: true, points: 432, unite: 'réacteurs' },
      formes: ['point'],
    },
    {
      id: 'basel-parking',
      noms: { en: 'Public car parks', fr: 'Parkings publics' },
      theme: 'mobilite',
      pays: 'CH',
      couverture: 'Bâle-Ville (Suisse) : les parkings en ouvrage du canton.',
      variables: ['nom', 'adresse', 'parking'],
      donnees: { disponible: true, points: 41, unite: 'ouvrages' },
      formes: ['point'],
    },
    {
      id: 'fr-paris-schools',
      noms: { en: 'Primary schools', fr: 'Écoles élémentaires de Paris' },
      theme: 'education',
      pays: 'FR',
      couverture: 'Paris (France).',
      variables: ['écoles', 'adresse'],
      donnees: { disponible: true, points: 441, unite: 'écoles' },
      formes: ['point'],
    },
    {
      id: 'sanctions-eu',
      noms: { en: 'EU sanctions', fr: 'Sanctions UE' },
      theme: 'sanctions',
      pays: null,
      couverture: null,
      variables: [],
      donnees: { disponible: false, points: null, unite: null },
      formes: [],
    },
  ],
};

const search = createLayerSearch(index);

test('« uranium » trouve la couche des centrales', () => {
  const rows = search.search('uranium');
  assert.equal(rows[0].id, 'nuclear');
  assert.equal(rows[0].donnees.disponible, true);
});

test('un pays trouve ses couches', () => {
  const suisse = search.search('suisse').map((row) => row.id);
  assert.ok(suisse.includes('basel-parking'), `trouvé : ${suisse.join(', ')}`);
  const france = search.search('france').map((row) => row.id);
  assert.ok(france.includes('fr-paris-schools'), `trouvé : ${france.join(', ')}`);
});

test('un pays se cherche par son nom, pas seulement par son code', () => {
  const parPays = createLayerSearch({
    layers: [
      {
        id: 'trafford-hospitals',
        noms: { fr: 'Hôpitaux' },
        pays: 'GB',
        paysNom: 'Royaume-Uni',
        couverture: 'Trafford',
        donnees: { disponible: false, points: null },
      },
    ],
  });
  assert.equal(parPays.search('royaume-uni')[0].id, 'trafford-hospitals');
});

test('un thème et un nom trouvent aussi', () => {
  assert.ok(search.search('education').some((row) => row.id === 'fr-paris-schools'));
  assert.ok(search.search('nucléaire').some((row) => row.id === 'nuclear'));
  assert.ok(search.search('parkings').some((row) => row.id === 'basel-parking'));
});

test('une couche sans données reste trouvable et marquée', () => {
  const rows = search.search('sanctions');
  assert.ok(rows.some((row) => row.id === 'sanctions-eu'));
  const row = rows.find((entry) => entry.id === 'sanctions-eu');
  assert.equal(row.donnees.disponible, false);
  assert.equal(row.donnees.points, null);
});

test('une requête vide rend les couches disponibles d’abord, pas l’alphabet', () => {
  const rows = search.search('');
  assert.equal(rows.length, 4);
  assert.equal(rows[0].donnees.disponible, true);
  assert.equal(rows[1].donnees.disponible, true);
  assert.equal(rows[2].donnees.disponible, true);
  assert.equal(rows[3].id, 'sanctions-eu');
});

test('une requête inconnue ne casse rien et garde les disponibles devant', () => {
  const rows = search.search('zzzz');
  assert.equal(rows.length, 4);
  assert.equal(rows.at(-1).id, 'sanctions-eu');
});

test('la limite coupe la liste sans erreur', () => {
  assert.equal(search.search('', { limit: 2 }).length, 2);
  assert.equal(search.search('uranium', { limit: 1 }).length, 1);
});

test('une source trouvée par son nom, pas seulement par son nom de couche', () => {
  const parSource = createLayerSearch({
    layers: [
      {
        id: 'nuclear',
        noms: { fr: 'Centrales nucléaires' },
        source: 'World Resources Institute — Global Power Plant Database',
        donnees: { disponible: true, points: 432, unite: 'réacteurs' },
      },
    ],
  });
  assert.equal(parSource.search('resources institute')[0].id, 'nuclear');
});

test('une couche vide dit pourquoi, et ce qui lui manque', () => {
  const sansFiche = emptyLayerReason({ id: 'x', qualification: null });
  assert.match(sansFiche.raison, /fiche de qualification/);
  assert.match(sansFiche.manque, /relevé daté/);

  const qualifiee = emptyLayerReason({ id: 'y', qualification: 'qualifie' });
  assert.match(qualifiee.raison, /aucun relevé/);

  const fermee = emptyLayerReason({
    id: 'z',
    qualification: null,
    raison: 'Aucun flux public.',
  });
  assert.match(fermee.raison, /La source ne publie aucun flux/);
  assert.match(fermee.manque, /flux public/);
});

test('fold retire les accents, pour que « nucleaire » trouve « nucléaire »', () => {
  assert.equal(fold('  Nucléaire  '), 'nucleaire');
  assert.ok(search.search('nucleaire').some((row) => row.id === 'nuclear'));
});
