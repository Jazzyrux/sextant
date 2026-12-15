/* ATLAS — vague 2, famille 5 : territoires à risques importants
 * d'inondation (TRI). Les zones de bruit stratégiques nationales ne sont pas
 * posées ici : leurs 97 archives ZIP Cerema (525,2 Mo) sont des shapefiles
 * sans WFS national, et les cartes WFS GeoIDE sont sans en-tête CORS ; ce
 * blocage est nommé dans la fiche et dans docs/sources/vague2-territoires.md.
 *
 * Les TRI viennent du WFS public Géorisques (CORS *), six couches
 * LIMITETRI_FXX/GLP/GUY/MTQ/MYT/REU, paginées par 100 jusqu'à la dernière
 * entité : 128 polygones entiers, tous anneaux et sommets conservés.
 */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  if (!v2) return;
  const { getWfsGml, parseGmlFeatures } = v2.helpers;

  const WFS = 'https://www.georisques.gouv.fr/services';
  const CODES = ['FXX', 'GLP', 'GUY', 'MTQ', 'MYT', 'REU'];
  const PAGE = 100;

  function numberFrom(value) {
    const num = Number(String(value ?? '').replace(/\s/g, '').replace(',', '.'));
    return Number.isFinite(num) ? num : null;
  }

  async function readTri() {
    const records = [];
    const counts = {};
    let vertices = 0;
    let partsTotal = 0;

    for (const code of CODES) {
      let start = 0;
      let count = 0;
      for (let page = 0; page < 100; page += 1) {
        const xml = await getWfsGml(WFS, `ms:LIMITETRI_${code}`, {
          COUNT: String(PAGE),
          STARTINDEX: String(start),
        });
        const features = parseGmlFeatures(xml);
        if (!features.length) break;
        for (const feature of features) {
          const parts = feature.polygons.flat();
          if (!parts.length) continue;
          let ringVertices = 0;
          for (const ring of parts) ringVertices += ring.length;
          vertices += ringVertices;
          partsTotal += parts.length;
          const p = feature.properties || {};
          const name = p.nom || p.NOM || p.id_tri || feature.gmlId || `TRI ${code}`;
          const habPerm = numberFrom(p.hab_perm);
          const habSaison = numberFrom(p.hab_saison);
          records.push({
            parts,
            label: `${name}${code !== 'FXX' ? ` · ${code}` : ''}${habPerm != null ? ` · ${habPerm.toLocaleString('fr-FR')} hab. permanents` : ''}`,
            nom: name,
            idTri: p.id_tri || '',
            departement: code,
            habitantsPermanents: habPerm,
            habitantsSaisonniers: habSaison,
            dateEntree: p.datentree || '',
            dateSortie: p.datsortie || '',
          });
          count += 1;
        }
        start += features.length;
        if (features.length < PAGE) break;
      }
      counts[code] = count;
    }

    return {
      kind: 'polygons',
      records,
      count: records.length,
      derived: {
        method:
          'polygones publiés par le WFS Géorisques (GML 3.2, SRSNAME=EPSG:4326, axe latitude-longitude remis en longitude-latitude) ; aucun point dérivé',
        placed: records.length,
        total: records.length,
        note: `${records.length} TRI lus en entier (${CODES.map((code) => `${counts[code]} ${code}`).join(', ')}) · ${partsTotal.toLocaleString('fr-FR')} polygones entiers · ${vertices.toLocaleString('fr-FR')} sommets · zones de bruit stratégiques non posées : voir blocage chiffré dans la fiche`,
      },
    };
  }

  v2.register({
    id: 'ouv-fr-tri',
    label: 'Territoires à risques importants d’inondation (TRI) · Géorisques',
    unit: 'TRI',
    source:
      'Géorisques, WFS public ms:LIMITETRI_FXX/GLP/GUY/MTQ/MYT/REU (6 couches, pagination COUNT=100, STARTINDEX), 128 entités au total ; zones de bruit stratégiques : 97 ZIP Cerema 525,2 Mo en shapefiles sans WFS national et cartes WFS GeoIDE sans CORS, non posées',
    license: 'Licence Ouverte 2.0 (Etalab) — Géorisques',
    count: 128,
    bytes: 17184149,
    readAt: '2026-12-15T14:08:41Z',
    sourceUrl: 'https://www.georisques.gouv.fr/risques/inondations',
    method: 'polygones entiers du WFS Géorisques (6 couches), tous anneaux et sommets ; aucun point dérivé',
    color: 'rgba(255,120,120,.5)',
    read: readTri,
  });
})();
