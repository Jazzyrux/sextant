/**
 * Remettre en file les candidats qu'une recette dépassée a parqués.
 *
 * L'armée d'intégration est seule à écrire `.gev/agents/integration-army.json`,
 * et elle garde `integration-army.json.cycle` pendant toute la durée d'un
 * cycle. Ce script prend **le même verrou** : il ne peut donc pas se glisser
 * dans un cycle en cours et perdre la mise à jour de l'un ou de l'autre.
 *
 * Il ne devine pas : il sélectionne les candidats dont la raison de parc est
 * exactement celle qu'un correctif rend caduque — « aucune colonne de
 * coordonnées », « aucune ligne géolocalisée », « page HTML ». Un candidat
 * parqué pour une autre raison n'est pas touché.
 *
 * Usage :
 *   node scripts/requeue-candidates.mjs FR            (simulation)
 *   node scripts/requeue-candidates.mjs FR --apply
 */

import { readJsonFile, acquireFileLock, writeJsonFile } from '../services/starnet/agents/stateLock.js';

const args = process.argv.slice(2);
const country = String(args.find((arg) => /^[A-Za-z]{2}$/.test(arg)) || '').toUpperCase();
const apply = args.includes('--apply');
const file = process.env.GEV_INTEGRATION_STATE || '.gev/agents/integration-army.json';

/** The exact sentences this repair invalidates — nothing else. */
const STALE = /aucune colonne de coordonnées|aucune ligne géolocalisée|page html, pas un fichier/i;

const lock = acquireFileLock(`${file}.cycle`, { staleMs: 150_000 });
if (!lock) {
  console.error('cycle en cours sur l’armée : rien touché, relancer dans quelques minutes.');
  process.exit(2);
}

try {
  const state = readJsonFile(file);
  if (!state) throw new Error(`${file} illisible`);
  const touched = [];
  for (const team of Object.values(state.teams || {})) {
    if (country && team.country !== country) continue;
    for (const candidate of team.candidates || []) {
      if (candidate.status !== 'needs-connector') continue;
      if (!STALE.test(String(candidate.reason || ''))) continue;
      touched.push(candidate);
    }
  }
  console.log(
    `${touched.length} candidat(s) ${country || 'tous pays'} parqué(s) par la règle des coordonnées`,
  );
  for (const candidate of touched.slice(0, 10))
    console.log(' -', String(candidate.title || candidate.id).slice(0, 54).padEnd(56), String(candidate.reason).slice(0, 46));
  if (apply) {
    const now = Date.now();
    for (const candidate of touched) {
      candidate.status = 'queued';
      candidate.retryAt = 0;
      candidate.retries = 0;
      candidate.reason = `${String(candidate.reason).slice(0, 140)} — repris : un registre s’intègre en lignes, sans coordonnées.`;
    }
    state.lastRequeue = { at: now, by: 'requeue-candidates', country: country || 'ALL', count: touched.length };
    writeJsonFile(file, state);
    console.log(`remis en file : ${touched.length} candidat(s).`);
  } else {
    console.log('simulation — relancer avec --apply pour écrire.');
  }
} finally {
  lock.release();
}
