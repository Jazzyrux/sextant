/**
 * L'écriture de l'index, de l'état et de la couche de points.
 *
 * Une seule logique, partagée par la passe locale (`cadastre-lots.mjs`) et la
 * fusion d'une Release publiée (`cadastre-index-release.mjs`) : les deux
 * écrivent le même index, le même `etat.json` et la même couche de mailles.
 */
import { stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const PAS_MAILLE = 0.02;

const ecrireJson = (f, valeur) => writeFile(f, `${JSON.stringify(valeur, null, 1)}\n`);

export async function ecrireEtat(index, { etat, total }) {
  await ecrireJson(etat, {
    id: 'france-cadastre',
    total,
    faits: index.departments.map((d) => d.code).sort(),
    restants: index.restants ?? [],
    parcelles: index.count,
    octets: index.departments.reduce((somme, d) => somme + d.bytes, 0),
    updatedAt: index.updatedAt,
  });
}

export async function ecrireCouche(index, { layer, catalogue, total }) {
  const mailles = new Map();
  for (const listeMailles of Object.values(index.mailles)) {
    for (const [lon, lat, compte] of listeMailles) {
      const cle = `${lon}:${lat}`;
      mailles.set(cle, (mailles.get(cle) || 0) + compte);
    }
  }
  const points = [...mailles.entries()]
    .map(([cle, compte]) => {
      const [lon, lat] = cle.split(':').map(Number);
      return {
        lon,
        lat,
        count: compte,
        title: `${compte} parcelle${compte > 1 ? 's' : ''}`,
        meta: `Maille ${Math.round(PAS_MAILLE * 111000)} m · centres de parcelles réelles`,
      };
    })
    .sort((a, b) => b.count - a.count);

  index.count = index.departments.reduce((somme, d) => somme + d.parcelles, 0);
  index.ok = index.departments.length === total;
  index.updatedAt = new Date().toISOString();

  await ecrireJson(layer, {
    ok: points.length > 0,
    id: 'fr-cadastre-parcels',
    label: 'Parcelles cadastrales (Plan cadastral informatisé)',
    unit: 'points',
    count: index.count,
    posed: index.count,
    sourceUrl: 'https://cadastre.data.gouv.fr/data/etalab-cadastre/latest/geojson/departements/',
    license: 'Licence Ouverte 2.0',
    attribution:
      'Plan cadastral informatisé — Etalab/IGN (PCI) — https://cadastre.data.gouv.fr · ' +
      `${index.departments.length} départements lus en entier sur ${total}, ` +
      `${index.count} parcelles · géométrie servie à la demande par département ` +
      '(france-cadastre/index.json, morceaux en Release GitHub) · la maille de 0,02° ' +
      'compte les centres réels des parcelles',
    readAt: Date.parse(index.updatedAt),
    grid: { pas: PAS_MAILLE, cellules: points.length },
    maille: { pas: PAS_MAILLE, cellules: points.length },
    coverage: { departments: index.departments.length, total },
    index: {
      file: 'data/layers/france-cadastre/index.json',
      departments: index.departments.length,
      total,
      bytes: index.departments.reduce((somme, d) => somme + d.bytes, 0),
    },
    points,
  });

  const lignes = JSON.parse(await (await import('node:fs/promises')).readFile(catalogue, 'utf8'));
  const ligne = (lignes.layers || []).find((l) => l.id === 'fr-cadastre-parcels');
  if (ligne) {
    ligne.count = index.count;
    ligne.bytes = (await stat(layer)).size;
    ligne.updatedAt = index.updatedAt;
    await writeFile(catalogue, `${JSON.stringify(lignes, null, 1)}\n`);
  }
}

/** Les chemins publiés, un seul endroit. */
export function chemins(racine) {
  const out = path.join(racine, 'public', 'data', 'layers', 'france-cadastre');
  return {
    out,
    index: path.join(out, 'index.json'),
    etat: path.join(out, 'etat.json'),
    layer: path.join(racine, 'public', 'data', 'layers', 'fr-cadastre-parcels.json'),
    catalogue: path.join(racine, 'public', 'data', 'layers', 'index.json'),
  };
}
