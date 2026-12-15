/* ATLAS — vague 2, famille 6 : recensement des équipements sportifs (RES).
 *
 * data.gouv.fr, « Data ES - Recensement des équipements sportifs et lieux de
 * pratique (Complet) » (6a5036faf53d94a0ff7fa58f), ministère des Sports,
 * MAJ 2026-12-14 ; le jeu Géo2France 6892aaf0e2d522cdf0bc20b5 pointe vers le
 * même recensement (WMS dataes_sat). L'export CSV complet (333 623 lignes)
 * est lu en continu jusqu'à la dernière. Les 1 215 lignes sans coordonnée
 * publiée et les 4 coordonnées (0,0) invalides sont rattachées au centre de
 * leur commune (geo.api.gouv.fr) et déclarées comme points dérivés.
 */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  if (!v2) return;
  const { streamCsv, readJson } = v2.helpers;

  const RES_URL =
    'https://data.education.gouv.fr/api/explore/v2.1/catalog/datasets/data-es-recensement-des-equipements-sportifs-et-lieux-de-pratique-complet/exports/csv';
  const COMMUNES_URL = 'https://geo.api.gouv.fr/communes?fields=nom,code,centre&format=json';

  function coordinate(value) {
    const text = String(value ?? '').replace(',', '.').trim();
    if (!text) return null;
    const num = Number(text);
    return Number.isFinite(num) ? num : null;
  }

  function validPoint(lon, lat) {
    return lon != null && lat != null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lon === 0 && lat === 0);
  }

  async function readRes() {
    let head = null;
    let rows = 0;
    let sourcePlaced = 0;
    const records = [];
    const missing = [];

    await streamCsv(
      RES_URL,
      ';',
      (row) => {
        if (!head) {
          head = new Map(row.map((name, index) => [String(name || '').replace(/^\uFEFF/, '').trim(), index]));
          return;
        }
        rows += 1;
        const col = (name) => row[head.get(name)] ?? '';
        const lon = coordinate(col('equip_x'));
        const lat = coordinate(col('equip_y'));
        const codeCommune = String(col('new_code') || '').trim();
        const commune = String(col('new_name') || '').trim();
        const name = String(col('equip_nom') || col('inst_nom') || 'Équipement sportif').trim();
        const installation = String(col('inst_nom') || '').trim();
        const type = String(col('equip_type_name') || '').trim();
        const record = {
          lat: 0,
          lon: 0,
          count: 1,
          label: `${name}${installation && installation !== name ? ` · ${installation}` : ''}${type ? ` · ${type}` : ''}${commune ? ` · ${commune}` : ''}`,
          nom: name,
          installation,
          type,
          famille: String(col('equip_type_famille') || '').trim(),
          commune,
          codeInsee: codeCommune,
          adresse: String(col('inst_adresse') || '').trim(),
          codePostal: String(col('inst_cp') || '').trim(),
          numero: String(col('equip_numero') || '').trim(),
          sourceX: lon,
          sourceY: lat,
          derived: false,
        };
        if (validPoint(lon, lat)) {
          record.lon = lon;
          record.lat = lat;
          sourcePlaced += 1;
          records.push(record);
        } else {
          missing.push(record);
        }
      },
      { cache: 'no-cache' },
    );

    let derived = 0;
    let unresolved = 0;
    if (missing.length) {
      const communes = await readJson(COMMUNES_URL);
      const centres = new Map();
      for (const entry of Array.isArray(communes) ? communes : []) {
        const point = entry && entry.centre && entry.centre.coordinates;
        if (Array.isArray(point) && point.length >= 2) centres.set(entry.code, point);
      }
      for (const record of missing) {
        const centre = centres.get(record.codeInsee);
        if (!centre) {
          unresolved += 1;
          continue;
        }
        record.lon = Number(centre[0]);
        record.lat = Number(centre[1]);
        if (!validPoint(record.lon, record.lat)) {
          unresolved += 1;
          continue;
        }
        record.derived = true;
        record.label = `${record.label} · point dérivé au centre de la commune`;
        derived += 1;
        records.push(record);
      }
    }

    return {
      kind: 'points',
      records,
      count: records.length,
      derived: {
        method:
          'coordonnées publiées equip_x/equip_y (WGS 84) ; pour les lignes sans coordonnée, centre de la commune du code INSEE new_code fourni par geo.api.gouv.fr',
        placed: sourcePlaced,
        derived,
        total: rows,
        note: `${rows.toLocaleString('fr-FR')} lignes RES lues en entier · ${sourcePlaced.toLocaleString('fr-FR')} géolocalisées par la source (equip_x/equip_y) · ${derived.toLocaleString('fr-FR')} points dérivés au centre de la commune${unresolved ? ` · ${unresolved} sans localisation` : ''}`,
      },
    };
  }

  v2.register({
    id: 'ouv-fr-res',
    label: 'Équipements sportifs RES · recensement national',
    unit: 'équipements',
    source:
      'data.gouv.fr, « Data ES - Recensement des équipements sportifs et lieux de pratique (Complet) » (6a5036faf53d94a0ff7fa58f), ministère des Sports, MAJ 2026-12-14 ; export CSV ODS complet lu en continu ; jeu Géo2France 6892aaf0e2d522cdf0bc20b5 (WMS dataes_sat)',
    license: 'Licence Ouverte 2.0 (Etalab) — ministère des Sports / data.gouv.fr',
    count: 333623,
    bytes: 354545927,
    readAt: '2026-12-15T00:00:00Z',
    sourceUrl: 'https://www.data.gouv.fr/fr/datasets/data-es-recensement-des-equipements-sportifs-et-lieux-de-pratique/',
    method: 'equip_x/equip_y publiés ; 1 219 lignes (1 215 sans coordonnée, 4 coordonnées 0,0 invalides) rattachées au centre de commune (geo.api.gouv.fr), points dérivés déclarés',
    color: 'rgba(160,200,255,.85)',
    read: readRes,
  });
})();
