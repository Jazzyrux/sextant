/* ATLAS — vague 5, famille 5 : servitudes d'utilité publique linéaires et ponctuelles (WFS Géoplateforme). */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  const v5 = window.ATLAS_OPEN_BASES_V5;
  if (!v2 || !v5) return;
  const { lireWfsJson } = v5.helpers;
  const READ_AT = '2026-12-15T19:30:00Z';

  v2.register({
    id: 'ouv-fr-sup-assiettes-lineaires',
    label: 'Servitudes d’utilité publique — assiettes linéaires (WFS Géoplateforme)',
    unit: 'assiettes linéaires de servitude',
    source:
      'Géoplateforme / Géoportail de l’urbanisme — WFS data.geopf.fr/wfs/ows, couche wfs_sup:assiette_sup_l (7 731 assiettes linéaires de servitudes d’utilité publique)',
    license: 'Licence Ouverte 2.0 — IGN / Géoportail de l’urbanisme',
    count: 7731,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.geoportail-urbanisme.gouv.fr/',
    method:
      'lecture intégrale du WFS Géoplateforme par pages GeoJSON COUNT=2000 et STARTINDEX croissant ; chaque assiette linéaire est une ligne complète, tous sommets conservés ; aucun point dérivé',
    color: 'rgba(255,120,80,.85)',
    read: () =>
      lireWfsJson('wfs_sup:assiette_sup_l', 'lines', (p) => {
        const nom = p.nomass || p.nomsuplitt || 'Assiette de servitude';
        const type = p.typeass ? ` · ${p.typeass}` : '';
        const sup = p.suptype ? ` · ${p.suptype}` : '';
        const doc = p.partition ? ` · ${p.partition}` : '';
        return `${nom}${type}${sup}${doc}`;
      }),
  });

  v2.register({
    id: 'ouv-fr-sup-generateurs-lineaires',
    label: 'Servitudes d’utilité publique — générateurs linéaires (WFS Géoplateforme)',
    unit: 'générateurs linéaires de servitude',
    source:
      'Géoplateforme / Géoportail de l’urbanisme — WFS data.geopf.fr/wfs/ows, couche wfs_sup:generateur_sup_l (27 071 générateurs linéaires de servitudes)',
    license: 'Licence Ouverte 2.0 — IGN / Géoportail de l’urbanisme',
    count: 27071,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.geoportail-urbanisme.gouv.fr/',
    method:
      'lecture intégrale du WFS Géoplateforme par pages GeoJSON COUNT=2000 et STARTINDEX croissant ; chaque générateur linéaire est une ligne complète, tous sommets conservés ; aucun point dérivé',
    color: 'rgba(220,90,60,.9)',
    read: () =>
      lireWfsJson('wfs_sup:generateur_sup_l', 'lines', (p) => {
        const nom = p.nomgen || p.nomsuplitt || 'Générateur de servitude';
        const type = p.typegen ? ` · ${p.typegen}` : '';
        const tension = p.tension ? ` · ${p.tension}` : '';
        const sup = p.suptype ? ` · ${p.suptype}` : '';
        return `${nom}${type}${tension}${sup}`;
      }),
  });

  v2.register({
    id: 'ouv-fr-sup-generateurs-ponctuels',
    label: 'Servitudes d’utilité publique — générateurs ponctuels (WFS Géoplateforme)',
    unit: 'générateurs ponctuels de servitude',
    source:
      'Géoplateforme / Géoportail de l’urbanisme — WFS data.geopf.fr/wfs/ows, couche wfs_sup:generateur_sup_p (599 générateurs ponctuels de servitudes)',
    license: 'Licence Ouverte 2.0 — IGN / Géoportail de l’urbanisme',
    count: 599,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.geoportail-urbanisme.gouv.fr/',
    method:
      'lecture intégrale du WFS Géoplateforme par pages GeoJSON COUNT=2000 et STARTINDEX croissant ; un point par générateur ponctuel publié, aucun point dérivé',
    color: 'rgba(220,90,60,.9)',
    read: () =>
      lireWfsJson('wfs_sup:generateur_sup_p', 'points', (p) => {
        const nom = p.nomgen || p.nomsuplitt || 'Générateur ponctuel de servitude';
        const type = p.typegen ? ` · ${p.typegen}` : '';
        const sup = p.suptype ? ` · ${p.suptype}` : '';
        const doc = p.partition ? ` · ${p.partition}` : '';
        return `${nom}${type}${sup}${doc}`;
      }),
  });
})();
