/**
 * Les véhicules de transport en commun, lus dans un flux GTFS-Realtime.
 *
 * GTFS-Realtime est du protobuf : pas de fichier GeoJSON, pas de colonne
 * latitude. Le flux Atoumod publie la position de chaque véhicule en service
 * sur les réseaux urbains et interurbains de Normandie, à l'instant de la
 * lecture. Le champ `read` décode le message et rend une collection de points ;
 * le pipeline y ajoute ensuite le pays, la licence et le niveau.
 *
 * Ce que la couche refuse :
 *  - un véhicule sans position (arrêt, coupure GPS) est compté dans `skipped`,
 *    jamais posé à (0, 0) ;
 *  - une lecture en échec lève une erreur nommée : la couche ne sert pas un
 *    instantané périmé en le faisant passer pour du direct ;
 *  - un flux qui n'est pas un FeedMessage est refusé.
 */

import { fetchBytes } from './http.mjs';
import { fields, firstField, firstString } from './protobuf.mjs';

const FEED_URL =
  'https://proxy.transport.data.gouv.fr/resource/atoumod-gtfs-rt-vehicle-position';

/** Le descripteur d'un véhicule (VehicleDescriptor) : identifiant et libellé. */
function vehicleDescriptor(buffer) {
  if (!buffer) return {};
  return {
    id: firstString(buffer, 1),
    label: firstString(buffer, 2),
    plate: firstString(buffer, 3),
  };
}

/** Le voyage (TripDescriptor) : ligne et course publiées par l'exploitant. */
function tripDescriptor(buffer) {
  if (!buffer) return {};
  return {
    tripId: firstString(buffer, 1),
    routeId: firstString(buffer, 5),
    directionId: firstField(buffer, 6),
    startDate: firstString(buffer, 3),
  };
}

/** La position (Position) : latitude puis longitude, en flottants 32 bits. */
function position(buffer) {
  if (!buffer) return null;
  const found = {};
  for (const field of fields(buffer)) {
    if (field.number === 1 && field.wireType === 5) found.lat = field.value;
    if (field.number === 2 && field.wireType === 5) found.lon = field.value;
    if (field.number === 3 && field.wireType === 5) found.bearing = field.value;
    if (field.number === 4 && field.wireType === 0) found.odometer = field.value;
    if (field.number === 5 && field.wireType === 5) found.speed = field.value;
  }
  return found;
}

/** Une position exploitable : numérique, dans les bornes, pas à (0, 0). */
function usablePosition(found) {
  if (!found) return false;
  const { lat, lon } = found;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return false;
  if (Math.abs(lat) < 1e-3 && Math.abs(lon) < 1e-3) return false;
  return true;
}

/**
 * Décode un FeedMessage GTFS-RT : l'en-tête, puis les entités. Une entité est
 * un véhicule, un changement de course ou une alerte ; seule la position de
 * véhicule devient un point.
 */
export function decodeFeed(buffer, { fetchedAt = new Date().toISOString() } = {}) {
  let feedTimestamp = null;
  let entities = 0;
  let skipped = 0;
  let sawHeader = false;
  const features = [];
  for (const field of fields(buffer)) {
    if (field.number === 1 && field.wireType === 2) {
      sawHeader = true;
      const timestamp = firstField(field.value, 3);
      if (typeof timestamp === 'number') feedTimestamp = timestamp;
      continue;
    }
    if (field.number !== 2 || field.wireType !== 2) continue;
    entities += 1;
    const entityId = firstString(field.value, 1);
    const vehicle = firstField(field.value, 4);
    const positionField = vehicle ? firstField(vehicle, 2) : null;
    const found = position(positionField);
    if (!usablePosition(found)) {
      skipped += 1;
      continue;
    }
    const trip = tripDescriptor(vehicle ? firstField(vehicle, 1) : null);
    // GTFS-RT : le descripteur du véhicule est le champ 8 (le champ 7 est
    // l'ancien `stop_id`, une chaîne, pas un message).
    const descriptor = vehicleDescriptor(vehicle ? firstField(vehicle, 8) : null);
    const timestamp = vehicle ? firstField(vehicle, 5) : null;
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [found.lon, found.lat] },
      properties: {
        id: entityId,
        vehicle_id: descriptor.id || entityId || null,
        vehicle_label: descriptor.label || null,
        trip_id: trip.tripId || null,
        route_id: trip.routeId || null,
        direction_id: Number.isFinite(trip.directionId) ? trip.directionId : null,
        timestamp: typeof timestamp === 'number' ? timestamp : feedTimestamp,
        bearing: Number.isFinite(found.bearing) ? found.bearing : null,
        speed: Number.isFinite(found.speed) ? found.speed : null,
      },
    });
  }
  if (!sawHeader && entities === 0)
    throw new Error('réponse non GTFS-RT : aucun en-tête ni entité');
  return { features, entities, skipped, feedTimestamp, fetchedAt };
}

/** Lit le flux réel et rend une FeatureCollection, plus les compteurs lus. */
export async function readGtfsRtFeed({
  fetchImpl = globalThis.fetch,
  url = FEED_URL,
  maxBytes = 8 * 1024 * 1024,
} = {}) {
  const buffer = await fetchBytes(url, { fetchImpl, maxBytes });
  const decoded = decodeFeed(buffer);
  return {
    type: 'FeatureCollection',
    features: decoded.features,
    entities: decoded.entities,
    skipped: decoded.skipped,
    feedTimestamp: decoded.feedTimestamp,
    fetchedAt: decoded.fetchedAt,
    bytes: buffer.length,
  };
}

/**
 * La couche. Le flux nommé n'est pas « la France » : c'est l'agrégat normand
 * d'Atoumod, choisi parce qu'il publie des positions sans clé et sans
 * inscription. Les autres réseaux demandent leur propre branchement plus tard.
 */
export const LAYER = Object.freeze({
  id: 'fr-gtfsrt-vehicles',
  label: 'Véhicules de transport en commun en temps réel',
  country: 'FR',
  area: 'Normandie (réseaux urbains et interurbains Atoumod)',
  theme: 'mobilite',
  icon: '🚌',
  color: '#34d399',
  portal: 'https://transport.data.gouv.fr',
  dataset:
    'Agrégat des réseaux urbains et interurbains de Normandie — GTFS-RT vehicle positions',
  datasetUrl:
    'https://transport.data.gouv.fr/datasets/base-de-donnees-multimodale-des-reseaux-de-transport-public-normands',
  resourceUrl: FEED_URL,
  licence: 'Licence Ouverte 2.0 (jeu transport.data.gouv.fr)',
  fields: {
    name: ['vehicle_id'],
    street: [],
    locality: [],
    postcode: [],
    category: ['route_id'],
    notes: ['trip_id', 'timestamp'],
  },
  ttlHours: 1,
  maxPoints: 5000,
  note:
    "Lecture instantanée du flux GTFS-Realtime nommé (Normandie, Atoumod) : ce n'est pas l'ensemble des réseaux français. Un véhicule sans position est compté, jamais posé ; l'horodatage de l'en-tête du flux est conservé quand il est publié.",
  read: ({ fetchImpl = globalThis.fetch, maxBytes } = {}) =>
    readGtfsRtFeed({ fetchImpl, url: FEED_URL, maxBytes }),
});
