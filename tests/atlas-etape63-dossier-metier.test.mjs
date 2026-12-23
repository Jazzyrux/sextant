import test from 'node:test';
import assert from 'node:assert/strict';
import { estDossierMetier, median, pointInCommune, norm } from '../scripts/atlas-dossier-metier.mjs';

test('étape 63 — détection générique des dossiers métier', () => {
  assert.equal(estDossierMetier('Je prépare le rachat d’une PME (NAF 81.22Z) en Seine-Maritime, 50 à 199 salariés'), true);
  assert.equal(estDossierMetier('Compare Sedan, Rethel et Givet avec population INSEE, RPPS et FINESS'), true);
  assert.equal(estDossierMetier('Cherche un entrepôt logistique : prix DVF, risques Géorisques, population et accessibilité'), true);
  assert.equal(estDossierMetier('Bonjour, quelle heure est-il ?'), false);
  assert.equal(estDossierMetier('Affiche les routes du département des Landes'), false);
});

test('étape 63 — médiane et normalisation', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([1, 4, 2, 3]), 2.5);
  assert.equal(median([]), null);
  assert.equal(norm('Châteaudun  (28)'), 'chateaudun (28)');
  assert.equal(norm('Saint-Lubin-des-Joncherets'), 'saint-lubin-des-joncherets');
});

test('étape 63 — appartenance à une commune (contour GeoJSON)', () => {
  const commune = { contour: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]] } };
  assert.equal(pointInCommune(0.5, 0.5, commune), true);
  assert.equal(pointInCommune(1.5, 0.5, commune), false);
  assert.equal(pointInCommune(0.5, 0.5, { contour: null }), null);
});
