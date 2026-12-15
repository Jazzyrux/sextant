/* ATLAS — sixième vague, famille 2 : zones d'accélération des énergies renouvelables (WFS Géoplateforme). */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  const v6 = window.ATLAS_OPEN_BASES_V6;
  if (!v2 || !v6) return;
  const { lireWfsPolygones } = v6.helpers;
  const READ_AT = '2026-12-15T20:10:00Z';

  const LIBELLE = (p) => {
    const nom = p.nom || 'ZAER';
    const filiere = p.filiere ? ` · ${p.filiere}` : '';
    const detail = [p.detail_filiere1, p.detail_filiere2, p.detail_filiere3]
      .filter(Boolean)
      .join(' / ');
    const commune = p.cog ? ` · commune ${p.cog}` : '';
    const dep = p.dep ? ` · dép. ${p.dep}` : '';
    return `${nom}${filiere}${detail ? ` · ${detail}` : ''}${commune}${dep}`;
  };
  const PROPS = (p) => ({
    nom: p.nom || '',
    filiere: p.filiere || '',
    detail_filiere1: p.detail_filiere1 || '',
    detail_filiere2: p.detail_filiere2 || '',
    detail_filiere3: p.detail_filiere3 || '',
    cog: p.cog || '',
    dep: p.dep || '',
    epci: p.epci || '',
    usage_sol: p.usage_sol || '',
    productible: p.productible ?? null,
    puissance: p.puissance ?? null,
  });

  const lireZaer = (extra = {}) =>
    lireWfsPolygones('zaer:zaer', LIBELLE, {
      page: 5000,
      workers: 8,
      proprietesDe: PROPS,
      ...extra,
    });

  v2.register({
    id: 'ouv-fr-zaer',
    label: 'ZAER — zones d’accélération des énergies renouvelables (WFS Géoplateforme)',
    unit: 'zones d’accélération des énergies renouvelables',
    source:
      'Géoplateforme / data.gouv.fr — WFS data.geopf.fr/wfs/ows, couche zaer:zaer (1 120 128 zones d’accélération des énergies renouvelables, tous départements)',
    license: 'Licence Ouverte 2.0 — IGN / data.gouv.fr',
    count: 1120128,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.data.gouv.fr/fr/datasets/?q=zones%20d%27acc%C3%A9l%C3%A9ration%20des%20%C3%A9nergies%20renouvelables',
    method:
      'lecture intégrale du WFS Géoplateforme par pages GeoJSON COUNT=5000 et STARTINDEX croissant, pages chargées à la demande à l’activation de la couche ; tous les polygones, anneaux et sommets conservés ; aucun point dérivé',
    color: 'rgba(255,190,70,.55)',
    read: () => lireZaer(),
    streamKind: 'polygons',
    stream: (handlers = {}) => lireZaer({ onBatch: handlers.onBatch, signal: handlers.signal }),
  });
})();
