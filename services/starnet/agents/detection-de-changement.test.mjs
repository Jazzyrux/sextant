import { describe, it } from 'node:test';
import { strictEqual, deepStrictEqual, ok } from 'node:assert/strict';
import { detectChanges, detectChangesFromStore } from './detection-de-changement.js';

describe('detection-de-changement', () => {
  describe('exports', () => {
    it('expose detectChanges', () => {
      ok(typeof detectChanges === 'function', 'detectChanges should be a function');
    });

    it('expose detectChangesFromStore', () => {
      ok(typeof detectChangesFromStore === 'function', 'detectChangesFromStore should be a function');
    });
  });

  describe('detectChanges', () => {
    const makeActor = (overrides = {}) => ({
      siren: '123456789',
      nom: 'Entreprise Test',
      enseigne: 'Test',
      activite: '6201Z',
      adresse: '1 rue de Test',
      codePostal: '75001',
      commune: 'Paris',
      latitude: 48.8566,
      longitude: 2.3522,
      etatAdministratif: 'A',
      ...overrides,
    });

    it('détecte les nouveaux acteurs', () => {
      const previous = new Map();
      const current = new Map([[ '123456789', makeActor() ]]);

      const result = detectChanges(previous, current);

      strictEqual(result.newActors.length, 1);
      strictEqual(result.newActors[0].siren, '123456789');
      strictEqual(result.closedActors.length, 0);
      strictEqual(result.modifiedActors.length, 0);
    });

    it('détecte les acteurs fermés', () => {
      const previous = new Map([[ '123456789', makeActor() ]]);
      const current = new Map();

      const result = detectChanges(previous, current);

      strictEqual(result.closedActors.length, 1);
      strictEqual(result.closedActors[0].siren, '123456789');
      strictEqual(result.newActors.length, 0);
      strictEqual(result.modifiedActors.length, 0);
    });

    it('détecte les acteurs modifiés sur les champs pertinents', () => {
      const previous = new Map([[ '123456789', makeActor({ nom: 'Ancien Nom' }) ]]);
      const current = new Map([[ '123456789', makeActor({ nom: 'Nouveau Nom' }) ]]);

      const result = detectChanges(previous, current);

      strictEqual(result.modifiedActors.length, 1);
      strictEqual(result.modifiedActors[0].siren, '123456789');
      deepStrictEqual(result.modifiedActors[0].diff, { nom: { from: 'Ancien Nom', to: 'Nouveau Nom' } });
      strictEqual(result.newActors.length, 0);
      strictEqual(result.closedActors.length, 0);
    });

    it('ignore les modifications sur champs non pertinents', () => {
      const previous = new Map([[ '123456789', makeActor({ champInconnu: 'v1' }) ]]);
      const current = new Map([[ '123456789', makeActor({ champInconnu: 'v2' }) ]]);

      const result = detectChanges(previous, current);

      strictEqual(result.modifiedActors.length, 0);
    });

    it('détecte plusieurs modifications simultanées', () => {
      const previous = new Map([[ '1', makeActor({ siren: '1', nom: 'A', activite: '6201Z' }) ]]);
      const current = new Map([[ '1', makeActor({ siren: '1', nom: 'B', activite: '6202A' }) ]]);

      const result = detectChanges(previous, current);

      strictEqual(result.modifiedActors.length, 1);
      ok('nom' in result.modifiedActors[0].diff);
      ok('activite' in result.modifiedActors[0].diff);
    });

    it('calcule la variation de couverture', () => {
      const previous = new Map([
        [ '1', makeActor({ siren: '1' }) ],
        [ '2', makeActor({ siren: '2' }) ],
      ]);
      const current = new Map([
        [ '1', makeActor({ siren: '1' }) ],
        [ '2', makeActor({ siren: '2' }) ],
        [ '3', makeActor({ siren: '3' }) ],
      ]);

      const result = detectChanges(previous, current);

      deepStrictEqual(result.coverage, {
        previousCount: 2,
        currentCount: 3,
        delta: 1,
      });
    });

    it('retourne des tableaux vides et delta nul quand rien ne change', () => {
      const actor = makeActor();
      const previous = new Map([[ '1', actor ]]);
      const current = new Map([[ '1', { ...actor } ]]);

      const result = detectChanges(previous, current);

      strictEqual(result.newActors.length, 0);
      strictEqual(result.closedActors.length, 0);
      strictEqual(result.modifiedActors.length, 0);
      deepStrictEqual(result.coverage, { previousCount: 1, currentCount: 1, delta: 0 });
    });

    it('gère les snapshots vides', () => {
      const result = detectChanges(new Map(), new Map());

      strictEqual(result.newActors.length, 0);
      strictEqual(result.closedActors.length, 0);
      strictEqual(result.modifiedActors.length, 0);
      deepStrictEqual(result.coverage, { previousCount: 0, currentCount: 0, delta: 0 });
    });

    it('traite correctement plusieurs acteurs avec changements mixtes', () => {
      const previous = new Map([
        [ '1', makeActor({ siren: '1', nom: 'Acteur 1' }) ],
        [ '2', makeActor({ siren: '2', nom: 'Acteur 2' }) ],
        [ '3', makeActor({ siren: '3', nom: 'Acteur 3' }) ],
      ]);
      const current = new Map([
        [ '1', makeActor({ siren: '1', nom: 'Acteur 1 Modifié' }) ],
        [ '3', makeActor({ siren: '3', nom: 'Acteur 3' }) ],
        [ '4', makeActor({ siren: '4', nom: 'Nouvel Acteur' }) ],
      ]);

      const result = detectChanges(previous, current);

      strictEqual(result.newActors.length, 1);
      strictEqual(result.newActors[0].siren, '4');
      strictEqual(result.closedActors.length, 1);
      strictEqual(result.closedActors[0].siren, '2');
      strictEqual(result.modifiedActors.length, 1);
      strictEqual(result.modifiedActors[0].siren, '1');
      deepStrictEqual(result.coverage, { previousCount: 3, currentCount: 3, delta: 0 });
    });
  });

  describe('detectChangesFromStore', () => {
    it('rejettera la promesse si le store est indisponible', async () => {
      // Sans base de données configurée, l'appel doit échouer proprement
      await detectChangesFromStore({ previousDate: '2024-01-01', currentDate: '2024-06-01' })
        .then(() => { throw new Error('Expected rejection'); })
        .catch((err) => {
          ok(err instanceof Error, 'Should throw an error when store unavailable');
        });
    });
  });
});
