/**
 * La maquette de démonstration, côté navigateur.
 *
 * `scripts/revit-mcp-fixture.mjs` porte la même géométrie pour le pont de
 * vérification ; ce module en est le miroir importable par le bundle — importer
 * le script Node tirerait `node:http` dans le navigateur, donc la copie est
 * assumée et **tenue** par `fixture.test.mjs`, qui compare les deux et échoue à
 * la moindre divergence.
 *
 * Ce que cette géométrie est : un jeu synthétique, cadre local en millimètres,
 * origine nulle, `fixture: true`. Ce qu'elle n'est pas : un modèle Revit. Le
 * rendu qui l'utilise le dit à l'écran, et `sources: ['fixture']` le dit dans la
 * réponse.
 */
export const GEOMETRIE_DEMO = Object.freeze({
  fixture: true,
  projectName: 'Fixture model',
  units: 'millimetres',
  origin: null,
  sources: Object.freeze(['fixture']),
  levels: Object.freeze([
    Object.freeze({ name: 'Level 1', elevation: 0 }),
    Object.freeze({ name: 'Level 2', elevation: 3200 }),
    Object.freeze({ name: 'Level 3', elevation: 6400 }),
  ]),
  elements: Object.freeze([
    Object.freeze({
      elementId: 1001,
      category: 'Walls',
      level: 'Level 1',
      min: [0, 0, 0],
      max: [8000, 200, 3000],
    }),
    Object.freeze({
      elementId: 1011,
      category: 'Walls',
      level: 'Level 1',
      min: [7800, 0, 0],
      max: [8000, 6000, 3000],
    }),
    Object.freeze({
      elementId: 1012,
      category: 'Walls',
      level: 'Level 1',
      min: [0, 5800, 0],
      max: [8000, 6000, 3000],
    }),
    Object.freeze({
      elementId: 1013,
      category: 'Walls',
      level: 'Level 1',
      min: [0, 0, 0],
      max: [200, 6000, 3000],
    }),
    Object.freeze({
      elementId: 1003,
      category: 'Doors',
      level: 'Level 1',
      min: [3000, 0, 0],
      max: [4000, 200, 2134],
    }),
    Object.freeze({
      elementId: 1005,
      category: 'Rooms',
      level: 'Level 1',
      min: [200, 200, 0],
      max: [7800, 5800, 3200],
    }),
    Object.freeze({
      elementId: 1020,
      category: 'Floors',
      level: 'Level 2',
      min: [0, 0, 3200],
      max: [8000, 6000, 3400],
    }),
    Object.freeze({
      elementId: 1004,
      category: 'Windows',
      level: 'Level 2',
      min: [7800, 2000, 4200],
      max: [8000, 3200, 5400],
    }),
    Object.freeze({
      elementId: 1008,
      category: 'Furniture',
      level: 'Level 2',
      min: [2200, 2400, 3400],
      max: [3700, 3150, 4150],
    }),
    Object.freeze({
      elementId: 1021,
      category: 'Floors',
      level: 'Level 3',
      min: [0, 0, 6400],
      max: [8000, 6000, 6600],
    }),
  ]),
});

/** `true` quand l'URL demande la démonstration (`?revit=fixture`). */
export function demonstrationDemandee(search) {
  try {
    return new URLSearchParams(String(search ?? '')).get('revit') === 'fixture';
  } catch {
    return false;
  }
}
