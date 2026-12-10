/**
 * La cité des cellules StarNet.
 *
 * Le roster contient 3 534 agents et 224 cellules, mais aucune surface ne les
 * montrait ensemble : l’ancienne page 4180 affichait six « salles » de service et le
 * harness une seule pièce HOME. Ce module lit les mêmes fichiers que `crew.js`
 * et construit la carte spatiale réelle : une cellule par bureau de chef, ses
 * rôles, son unité, son équipe d'intégration, sa salle de concertation, son
 * annexe JARVIS et son Ultron.
 *
 * Aucune valeur n'est inventée :
 *   - les agents, leurs niveaux et leurs XP viennent de `agent.save.json` ;
 *   - les runs viennent de `runs.jsonl` ;
 *   - les livrables viennent de `.gev/starnet/city-runs/index.json` (un
 *     livrable = un fichier écrit par un run réel, avec son runId) ;
 *   - l'état des rôles vient de `.gev/agents/factions.json`, des équipes
 *     d'intégration et du quart de nuit ;
 *   - une mesure absente reste `null`, jamais `0`.
 *
 * Le « niveau de cellule » est un compteur de chantier explicite : 1 +
 * nombre de livrables mesurés, plafonné à 20. Il ne remplace pas le niveau
 * d'agent, qui ne monte que sur une approbation explicite du propriétaire
 * (la route `/api/starnet/city/rate` transmet cette approbation au harness).
 *
 * La tour a 8 étages de 28 cellules, chacun avec un ascenseur et une facilité.
 * Le harness reste un plateau 2D : les étages sont la vue du donjon, pas 224
 * corps empilés dans une station qui ne sait pas dessiner deux niveaux.
 */

export { CITY_AMENITY_W, CITY_BLOCK_COLS, CITY_BLOCK_ROWS, CITY_CELLS_PER_FLOOR, CITY_CELL_H, CITY_CELL_W, CITY_COLUMNS, CITY_CORRIDOR_Y, CITY_ELEVATOR_X, CITY_FACILITY_H, CITY_FACILITY_Y, CITY_FLOORS, CITY_FLOOR_H, CITY_FLOOR_W, CITY_FORUMS, CITY_GAP, CITY_MAX_DELIVERABLES, CITY_ROWS, CITY_VERSION, CITY_WORLD_H, CITY_WORLD_W } from './city/base.js';
export { citySnapshot, clearCityCache } from './city/snapshot.js';
export { answerCity } from './city/answers.js';
