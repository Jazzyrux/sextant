/**
 * Registre unifié : le catalogue historique (113 entrées) + les nouvelles
 * sources temps réel (sources.json).
 *
 * Le catalogue historique reste la source de vérité pour ses entrées : on ne le
 * réécrit pas ici. On projette les deux fichiers sur une forme unique, on
 * valide, et on expose des sélecteurs.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PROTOCOLS,
  inferProtocol,
  isRealtime,
  refreshIntervalMs,
  requiresKey,
} from './protocols.mjs';

const here = dirname(fileURLToPath(import.meta.url));

export const FAMILIES = Object.freeze([
  'Géographie de référence',
  'Bâtiments et parcelles',
  'Entreprises et établissements',
  'Capacités et disponibilités',
  'Mobilité terrestre',
  'Maritime et ports',
  'Aviation et logistique',
  'Météo et aléas',
  'Observation terrestre',
  'Énergie et réseaux',
  'Immobilier et projets',
  'Emploi et compétences',
  'Commerce et production',
  'Économie et échanges',
  'Événements et contraintes',
  'Missions et résultats',
]);

export const DEFAULT_PATHS = Object.freeze({
  catalogue: resolve(here, '..', '..', 'catalogue_live_sources.json'),
  sources: resolve(here, '..', 'sources.json'),
});

function project(entry, origin) {
  return Object.freeze({
    id: entry.id,
    family: entry.family,
    name: entry.name,
    url: entry.url,
    protocol: inferProtocol(entry),
    auth: entry.auth || 'Libre',
    auth_env: entry.auth_env || null,
    cadence: entry.cadence || '',
    geom: entry.geom || '',
    tracks: entry.tracks || '',
    logic: entry.logic || '',
    license: entry.license || '',
    region: entry.region || 'Monde',
    docs: entry.docs || entry.url,
    realtime: isRealtime(entry),
    updateIntervalMs: refreshIntervalMs(entry),
    needsKey: requiresKey(entry),
    origin,
    probe: entry.probe || null,
  });
}

export function loadRegistry(paths = DEFAULT_PATHS) {
  const catalogue = JSON.parse(readFileSync(paths.catalogue, 'utf8'));
  const sources = JSON.parse(readFileSync(paths.sources, 'utf8'));
  const existing = (catalogue.sources || []).map((entry) => project(entry, 'catalogue'));
  const fresh = (sources.sources || []).map((entry) => project(entry, 'new'));
  return Object.freeze([...existing, ...fresh]);
}

/** Structural errors that must block a merge into the application. */
export function validateRegistry(entries) {
  const errors = [];
  const ids = new Set();
  for (const entry of entries) {
    if (!/^[a-z0-9-]+$/.test(entry.id)) errors.push(`${entry.id}: identifiant invalide`);
    if (ids.has(entry.id)) errors.push(`${entry.id}: identifiant en double`);
    ids.add(entry.id);
    if (!FAMILIES.includes(entry.family)) errors.push(`${entry.id}: famille inconnue « ${entry.family} »`);
    if (!/^(https|wss|mqtts):\/\//.test(entry.url)) errors.push(`${entry.id}: URL non sécurisée`);
    if (!PROTOCOLS.includes(entry.protocol)) errors.push(`${entry.id}: protocole inconnu`);
    if (!entry.logic || entry.logic.length < 12) errors.push(`${entry.id}: règle logique absente ou trop courte`);
    if (!entry.tracks) errors.push(`${entry.id}: aucun tracé décrit`);
    // Le catalogue historique note l'accès sans nommer de variable ; seules les
    // nouvelles entrées doivent dire où lire leur secret.
    if (entry.origin === 'new' && entry.needsKey && !entry.auth_env)
      errors.push(`${entry.id}: accès sous clé sans variable d'environnement`);
  }
  return errors;
}

export function summarize(entries) {
  const byFamily = {};
  const byProtocol = {};
  const byOrigin = { catalogue: 0, new: 0 };
  let ok = 0;
  let realtime = 0;
  for (const entry of entries) {
    byFamily[entry.family] = (byFamily[entry.family] || 0) + 1;
    byProtocol[entry.protocol] = (byProtocol[entry.protocol] || 0) + 1;
    byOrigin[entry.origin] += 1;
    if (entry.realtime) realtime += 1;
    if (entry.probe?.ok) ok += 1;
  }
  return { total: entries.length, ok, realtime, byFamily, byProtocol, byOrigin };
}

export const byFamily = (entries, family) => entries.filter((entry) => entry.family === family);
export const byProtocol = (entries, protocol) => entries.filter((entry) => entry.protocol === protocol);
export const realtimeOnly = (entries) => entries.filter((entry) => entry.realtime);
export const newSources = (entries) => entries.filter((entry) => entry.origin === 'new');
export const readyToWire = (entries) =>
  entries.filter((entry) => !entry.needsKey && ['http-json', 'geojson', 'http-text'].includes(entry.protocol));
