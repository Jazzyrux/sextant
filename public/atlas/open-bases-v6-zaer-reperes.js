/* ATLAS — sixième vague, famille 2 : repères des ZAER sans géométrie.
 *
 * La couche source `zaer:zaer` publie des entités dont certaines ont une
 * géométrie `null`. Aucune liste de codes n'est figée : le champ géométrique
 * est découvert par DescribeFeatureType, les entités sans géométrie sont
 * lues par filtre WFS `<champ> IS NULL`, puis chaque point est dérivé au
 * centre de la commune trouvée dans les propriétés via geo.api.gouv.fr.
 * Le point dérivé est déclaré dans le libellé et la fiche.
 */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  const v6 = window.ATLAS_OPEN_BASES_V6;
  if (!v2 || !v6) return;
  const READ_AT = '2026-12-16T03:00:00Z';

  const LIBELLE = (p) => {
    const nom = p.nom || 'ZAER';
    const filiere = p.filiere ? ` · ${p.filiere}` : '';
    const detail = [p.detail_filiere1, p.detail_filiere2, p.detail_filiere3]
      .filter((v) => v && v !== 'NULL')
      .join(' / ');
    const commune = p.cog ? ` · commune ${p.cog}` : '';
    const dep = p.dep ? ` · dép. ${p.dep}` : '';
    return `${nom}${filiere}${detail ? ` · ${detail}` : ''}${commune}${dep}`;
  };

  const PROPRIETES = (p) => ({
    nom: p.nom || '',
    filiere: p.filiere || '',
    detail_filiere1: p.detail_filiere1 || '',
    detail_filiere2: p.detail_filiere2 || '',
    detail_filiere3: p.detail_filiere3 || '',
    cog: p.cog || '',
    dep: p.dep || '',
    epci: p.epci || '',
    usage_sol: p.usage_sol || '',
    productible: p.productible ?? '',
    puissance: p.puissance ?? '',
  });

  const lire = (extra = {}) =>
    v6.helpers.lireWfsReperes('zaer:zaer', {
      libelle: LIBELLE,
      proprietes: PROPRIETES,
      ...extra,
    });

  v2.register({
    id: 'ouv-fr-zaer-reperes',
    label: 'ZAER — repères des entités sans géométrie (point dérivé au centre de commune)',
    unit: 'repères ZAER dérivés',
    source:
      'Géoplateforme — couche zaer:zaer : entités à géométrie null découvertes à l’exécution par filtre WFS ; point dérivé au centre de la commune publiée par geo.api.gouv.fr (code commune trouvé dans les propriétés)',
    license: 'Licence Ouverte 2.0 — IGN / data.gouv.fr / API géo',
    count: 77,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.data.gouv.fr/fr/datasets/?q=zones%20d%27acc%C3%A9l%C3%A9ration%20des%20%C3%A9nergies%20renouvelables',
    method:
      'champ géométrique découvert par DescribeFeatureType puis filtre WFS IS NULL ; point dérivé au centre de la commune (geo.api.gouv.fr) pour chaque entité ZAER sans géométrie ; aucun code commune, aucune liste de points figés ; libellé et fiche déclarent le point dérivé',
    color: 'rgba(255,190,70,.95)',
    read: () => lire(),
  });
})();
