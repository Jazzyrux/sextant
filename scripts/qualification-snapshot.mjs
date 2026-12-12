#!/usr/bin/env node
/**
 * Publie l'instantané de la qualification : `data/qualification/`.
 *
 * Le Pipeline est le seul écrivain. Ce script ne fait que l'appeler : il
 * remplit la file, tranche les fiches ouvertes si on le demande, puis copie les
 * fiches du magasin dans le dépôt et écrit l'index (compte, rangs, empreinte
 * SHA-256 par fiche). Aucune fiche n'est écrite à la main.
 *
 * Usage :
 *   node scripts/qualification-snapshot.mjs          # instantané seul
 *   node scripts/qualification-snapshot.mjs --read   # une lecture par flux ouvert, puis l'instantané
 */
import { qualificationService } from '../services/pipeline/services/qualification.mjs';

const args = new Set(process.argv.slice(2));

const filled = await qualificationService.fillQueue();
console.log(
  `file · ${filled.total} sources · ${filled.qualifiees} qualifiées · ${filled.aRevoir} à revoir · ${filled.refusees} refusées`,
);

if (args.has('--read')) {
  const read = await qualificationService.readOpen();
  console.log(
    `lecture · ${read.lues} flux lus · ${read.conservees} sous clé conservés · ${read.refusees} refusés`,
  );
}

const snapshot = qualificationService.exportSnapshot();
const { compte } = snapshot;
console.log(
  `instantané · ${compte.sources} sources · ${compte.fiches} fiches · ${compte.qualifiees} qualifiées · ${compte.aRevoir} à revoir · ${compte.refusees} refusées`,
);
