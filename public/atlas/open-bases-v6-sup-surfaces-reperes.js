/* ATLAS — sixième vague, famille 1 : repères des servitudes surfaciques sans géométrie.
 *
 * Aucune liste de communes, d'identifiants ni de coordonnées n'est figée.
 * Pour chaque couche, le champ géométrique est découvert par
 * DescribeFeatureType, les entités à géométrie null sont lues par filtre WFS,
 * puis le point est dérivé au centre publié par geo.api.gouv.fr selon le code
 * commune, département ou national trouvé dans les propriétés de la source.
 */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  const v6 = window.ATLAS_OPEN_BASES_V6;
  if (!v2 || !v6) return;
  const READ_AT = '2026-12-16T03:00:00Z';

  const LIBELLE_ASSIETTE = (p) => {
    const nom = p.nomass || p.nomsuplitt || 'Assiette de servitude';
    const type = p.typeass ? ` · ${p.typeass}` : '';
    const sup = p.suptype ? ` · ${p.suptype}` : '';
    return `${nom}${type}${sup}`;
  };
  const PROPS_ASSIETTE = (p) => ({
    nomass: p.nomass || '',
    typeass: p.typeass || '',
    suptype: p.suptype || '',
    partition: p.partition || '',
    nomsuplitt: p.nomsuplitt || '',
    gpuDocId: p.gpu_doc_id || '',
  });
  const LIBELLE_GENERATEUR = (p) => {
    const nom = p.nomgen || p.nomsuplitt || 'Générateur de servitude';
    const type = p.typegen ? ` · ${p.typegen}` : '';
    const sup = p.suptype ? ` · ${p.suptype}` : '';
    return `${nom}${type}${sup}`;
  };
  const PROPS_GENERATEUR = (p) => ({
    nomgen: p.nomgen || '',
    typegen: p.typegen || '',
    suptype: p.suptype || '',
    partition: p.partition || '',
    nomsuplitt: p.nomsuplitt || '',
    gpuDocId: p.gpu_doc_id || '',
  });

  function enregistrer(options) {
    const lire = (extra = {}) =>
      v6.helpers.lireWfsReperes(options.couche, {
        libelle: options.libelle,
        proprietes: options.proprietes,
        ...extra,
      });
    v2.register({
      id: options.id,
      label: options.label,
      unit: options.unit,
      source: options.source,
      license: 'Licence Ouverte 2.0 — IGN / Géoportail de l’urbanisme / API géo',
      count: options.count,
      bytes: 0,
      readAt: READ_AT,
      sourceUrl: 'https://www.geoportail-urbanisme.gouv.fr/',
      method:
        `champ géométrique découvert par DescribeFeatureType puis filtre WFS IS NULL sur ${options.couche} ; point dérivé au centre publié par geo.api.gouv.fr (commune, chef-lieu de département ou moyenne des chef-lieux pour le code national) ; aucun point, aucune commune ni aucun code figés ; libellé et fiche déclarent le point dérivé`,
      color: options.color,
      read: () => lire(),
    });
  }

  enregistrer({
    id: 'ouv-fr-sup-assiettes-surfaciques-reperes',
    couche: 'wfs_sup:assiette_sup_s',
    label: 'Servitudes d’utilité publique — repère de l’assiette surfacique sans géométrie',
    unit: 'repères d’assiettes surfaciques dérivés',
    count: 1,
    color: 'rgba(230,120,160,.95)',
    source:
      'Géoplateforme — couche wfs_sup:assiette_sup_s : entité à géométrie null découverte à l’exécution par filtre WFS ; point dérivé au centre de la commune publiée par geo.api.gouv.fr',
    libelle: LIBELLE_ASSIETTE,
    proprietes: PROPS_ASSIETTE,
  });

  enregistrer({
    id: 'ouv-fr-sup-generateurs-surfaciques-reperes',
    couche: 'wfs_sup:generateur_sup_s',
    label: 'Servitudes d’utilité publique — repères des générateurs surfaciques sans géométrie',
    unit: 'repères de générateurs surfaciques dérivés',
    count: 11,
    color: 'rgba(210,80,120,.95)',
    source:
      'Géoplateforme — couche wfs_sup:generateur_sup_s : entités à géométrie null découvertes à l’exécution par filtre WFS ; point dérivé au centre du chef-lieu de département ou au centre moyen des chef-lieux de département (code national) via geo.api.gouv.fr',
    libelle: LIBELLE_GENERATEUR,
    proprietes: PROPS_GENERATEUR,
  });
})();
