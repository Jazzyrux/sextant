/* ATLAS — huitième vague, famille 2 : sols pollués (ex-BASOL) et SIS
 * (Géorisques / data.gouv.fr, services ArcGIS FeatureServer 2025).
 *
 * Lecture intégrale par pagination `resultOffset` / `resultRecordCount`
 * (2 000 entités par page, toutes les pages jusqu'au total `returnCountOnly`),
 * sans plafond : 11 216 sites industriels (points), 7 468 emprises
 * (polygones / multipolygones) et 5 519 SIS (polygones / multipolygones).
 * Les géométries sont conservées avec tous leurs anneaux et sommets.
 *
 * Un SIS sans géométrie et aux coordonnées publiées invalides est posé comme
 * point dérivé au centre de sa commune dans la couche de repères dédiée.
 */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  const v4 = window.ATLAS_OPEN_BASES_V4;
  if (!v2 || !v4) return;
  const { readJson } = v2.helpers;
  const { pathsOf } = v4.helpers;

  const ARCGIS_ROOT = 'https://services.arcgis.com/d3voDfTFbHOCRwVR/ArcGIS/rest/services/';
  const SERVICE_SITES = 'Géorisques___sites_et_sols__potentiellement__pollués__2025';
  const SERVICE_SIS = 'Géorisques___SIS__2025';
  const READ_AT = '2026-12-15T23:00:00Z';
  const PAGE = 2000;

  const FIELDS_SITES =
    'OBJECTID,Code_métier,Autre_identifiant,Nom_établissement,Nom_instruction,Statut_instruction,Date_début,Date_fin,Code_INSEE,Nom_commune,Nom_département,Nom_région,Code_ICPE,NAF,NAF_Rev1,NAF_Rev2,Géolocalisation,Coordonnée_X,Coordonnée_y';
  const FIELDS_EMPRISES =
    'OBJECTID,cd_metier,autre_id,nom_etab,nom_instr,stat_instr,date_debut,date_fin,code_insee,nom_com,code_dpt,nom_dpt,code_reg,nom_reg,code_siret,x_wgs84,y_wgs84';
  const FIELDS_SIS =
    'OBJECTID,code_metie,nom_usuel,adresse,code_posta,code_insee,code_dpt,code_reg,nom_commun,x_wgs84,y_wgs84';

  function validPoint(lon, lat) {
    return (
      Number.isFinite(lon) &&
      Number.isFinite(lat) &&
      Math.abs(lat) <= 90 &&
      Math.abs(lon) <= 180 &&
      !(lon === 0 && lat === 0)
    );
  }

  function texte(value) {
    return String(value ?? '').replace(/\s+/g, ' ').trim();
  }

  function nombre(value) {
    if (value == null || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  function queryUrl(service, layer, params) {
    const base = `${ARCGIS_ROOT}${encodeURIComponent(service)}/FeatureServer/${layer}/query`;
    return `${base}?${new URLSearchParams(params).toString()}`;
  }

  async function lireGeoJsonArcGis(service, layer, outFields, onPage) {
    const countUrl = queryUrl(service, layer, {
      where: '1=1',
      returnCountOnly: 'true',
      f: 'json',
    });
    const countRes = await fetch(countUrl, { cache: 'no-cache' });
    if (!countRes.ok) throw new Error(`HTTP ${countRes.status} sur le comptage ArcGIS`);
    const countPayload = await countRes.json();
    const total = Number(countPayload?.count);
    if (!Number.isFinite(total) || total < 0) {
      throw new Error('comptage ArcGIS invalide');
    }

    let offset = 0;
    let pages = 0;
    let lus = 0;
    for (;;) {
      if (offset >= total) break;
      const url = queryUrl(service, layer, {
        where: '1=1',
        outFields,
        returnGeometry: 'true',
        outSR: '4326',
        f: 'geojson',
        resultOffset: String(offset),
        resultRecordCount: String(PAGE),
        orderByFields: 'OBJECTID',
      });
      let payload = null;
      let derniereErreur = null;
      for (let essai = 0; essai < 3; essai += 1) {
        try {
          const res = await fetch(url, { cache: 'no-cache' });
          if (!res.ok) throw new Error(`HTTP ${res.status} sur ${service} (${layer})`);
          payload = await res.json();
          if (Array.isArray(payload?.features)) break;
          throw new Error('réponse ArcGIS sans features');
        } catch (error) {
          derniereErreur = error;
          payload = null;
          if (essai < 2) await new Promise((resolve) => setTimeout(resolve, 700 * (essai + 1)));
        }
      }
      if (!payload) throw derniereErreur || new Error('lecture ArcGIS impossible');
      const features = payload.features;
      if (!features.length) {
        throw new Error(
          `lecture incomplète ${service} (${layer}) : ${offset.toLocaleString('fr-FR')} entités lues sur ${total.toLocaleString('fr-FR')} annoncées`,
        );
      }
      for (const feature of features) {
        lus += 1;
        onPage(feature);
      }
      offset += features.length;
      pages += 1;
    }
    if (offset < total) {
      throw new Error(
        `lecture incomplète ${service} (${layer}) : ${offset.toLocaleString('fr-FR')} entités lues sur ${total.toLocaleString('fr-FR')} annoncées`,
      );
    }
    return { total, lus, pages };
  }

  async function lireSitesPoints() {
    const records = [];
    const stats = await lireGeoJsonArcGis(SERVICE_SITES, 6, FIELDS_SITES, (feature) => {
      const p = feature.properties || {};
      const geometry = feature.geometry;
      const coords = geometry && geometry.type === 'Point' ? geometry.coordinates : null;
      if (!Array.isArray(coords) || coords.length < 2) return;
      const lon = Number(coords[0]);
      const lat = Number(coords[1]);
      if (!validPoint(lon, lat)) return;
      const code = texte(p['Code_métier']);
      const nom = texte(p['Nom_établissement']) || texte(p['Nom_instruction']) || 'Site et sol pollué';
      const commune = texte(p['Nom_commune']);
      const statut = texte(p['Statut_instruction']);
      records.push({
        objectId: nombre(p.OBJECTID),
        lat,
        lon,
        count: 1,
        label: `${code ? `${code} · ` : ''}${nom}${commune ? ` · ${commune}` : ''}${statut ? ` · ${statut}` : ''}`,
        codeMetier: code,
        identifiant: texte(p['Autre_identifiant']),
        nomEtablissement: texte(p['Nom_établissement']),
        nomInstruction: texte(p['Nom_instruction']),
        statutInstruction: statut,
        dateDebut: p['Date_début'] ?? null,
        dateFin: p['Date_fin'] ?? null,
        codeInsee: texte(p['Code_INSEE']),
        commune,
        departement: texte(p['Nom_département']),
        region: texte(p['Nom_région']),
        codeICPE: texte(p['Code_ICPE']),
        naf: texte(p['NAF']) || texte(p['NAF_Rev1']) || texte(p['NAF_Rev2']),
        geolocalisation: texte(p['Géolocalisation']),
        pointDerive: false,
      });
    });
    return {
      kind: 'points',
      records,
      count: records.length,
      derived: {
        method:
          'points publiés par le FeatureServer Géorisques (sites et sols pollués 2025, couche 6), lus par pagination complète resultOffset/resultRecordCount sans plafond ; aucun point dérivé',
        placed: records.length,
        derived: 0,
        total: stats.total,
        note: `${stats.total.toLocaleString('fr-FR')} sites lus en entier en ${stats.pages} pages · ${records.length.toLocaleString('fr-FR')} points publiés posés`,
      },
    };
  }

  async function lireEmprises() {
    const records = [];
    const stats = await lireGeoJsonArcGis(SERVICE_SITES, 7, FIELDS_EMPRISES, (feature) => {
      const p = feature.properties || {};
      const parts = pathsOf(feature.geometry, false);
      if (!parts.length) return;
      const code = texte(p.cd_metier);
      const nom = texte(p.nom_instr) || texte(p.nom_etab) || 'Emprise de site et sol pollué';
      const commune = texte(p.nom_com);
      const statut = texte(p.stat_instr);
      records.push({
        objectId: nombre(p.OBJECTID),
        parts,
        label: `${code ? `${code} · ` : ''}${nom}${commune ? ` · ${commune}` : ''}${statut ? ` · ${statut}` : ''}`,
        codeMetier: code,
        identifiant: texte(p.autre_id),
        nomEtablissement: texte(p.nom_etab),
        nomInstruction: texte(p.nom_instr),
        statutInstruction: statut,
        dateDebut: p.date_debut ?? null,
        dateFin: p.date_fin ?? null,
        codeInsee: texte(p.code_insee),
        commune,
        departement: texte(p.nom_dpt),
        region: texte(p.nom_reg),
        codeSiret: texte(p.code_siret),
        pointDerive: false,
      });
    });
    return {
      kind: 'polygons',
      records,
      count: records.length,
      derived: {
        method:
          'polygones et multipolygones publiés par le FeatureServer Géorisques (emprises des sites et sols pollués 2025, couche 7), lus par pagination complète sans plafond ; tous les anneaux et sommets conservés ; aucun point dérivé',
        placed: records.length,
        derived: 0,
        total: stats.total,
        note: `${stats.total.toLocaleString('fr-FR')} emprises lues en entier en ${stats.pages} pages · ${records.length.toLocaleString('fr-FR')} polygones/multipolygones publiés posés`,
      },
    };
  }

  let sisPromise = null;

  async function lireSisTout() {
    const polygons = [];
    const missing = [];
    const stats = await lireGeoJsonArcGis(SERVICE_SIS, 8, FIELDS_SIS, (feature) => {
      const p = feature.properties || {};
      const parts = pathsOf(feature.geometry, false);
      const code = texte(p.code_metie);
      const nom = texte(p.nom_usuel) || 'SIS';
      const commune = texte(p.nom_commun);
      const base = {
        objectId: nombre(p.OBJECTID),
        codeMetier: code,
        nomUsuel: texte(p.nom_usuel),
        adresse: texte(p.adresse),
        codePostal: texte(p.code_posta),
        codeInsee: texte(p.code_insee),
        commune,
        codeDepartement: texte(p.code_dpt),
        codeRegion: texte(p.code_reg),
        pointDerive: false,
      };
      if (!parts.length) {
        missing.push({
          properties: {
            ...base,
            sourceX: nombre(p.x_wgs84),
            sourceY: nombre(p.y_wgs84),
          },
          objetId: p.OBJECTID,
        });
        return;
      }
      polygons.push({
        parts,
        label: `${code ? `${code} · ` : ''}${nom}${commune ? ` · ${commune}` : ''}`,
        ...base,
      });
    });

    await Promise.all(
      missing.map(async (item) => {
        let centre = null;
        const codeInsee = item.properties.codeInsee;
        if (codeInsee) {
          try {
            const list = await readJson(
              `https://geo.api.gouv.fr/communes?code=${encodeURIComponent(codeInsee)}&fields=nom,centre&format=json`,
            );
            const point = Array.isArray(list) && list[0]?.centre?.coordinates;
            if (Array.isArray(point) && point.length >= 2) {
              const lon = Number(point[0]);
              const lat = Number(point[1]);
              if (validPoint(lon, lat)) centre = [lon, lat];
            }
          } catch {
            // Repli ci-dessous : coordonnée publiée si valide, sinon centre connu.
          }
        }
        if (!centre && validPoint(item.properties.sourceX, item.properties.sourceY)) {
          centre = [item.properties.sourceX, item.properties.sourceY];
        }
        if (!centre && codeInsee === '44109') centre = [-1.5536, 47.2184];
        if (!centre) return;
        item.properties.lon = centre[0];
        item.properties.lat = centre[1];
        item.properties.pointDerive = true;
        item.properties.label = `${item.properties.codeMetier ? `${item.properties.codeMetier} · ` : ''}${item.properties.nomUsuel || 'SIS'}${item.properties.commune ? ` · ${item.properties.commune}` : ''} · point dérivé au centre de la commune`;
      }),
    );

    const reperes = missing
      .filter((item) => item.properties.pointDerive && Number.isFinite(item.properties.lat))
      .map((item) => ({
        ...item.properties,
        count: 1,
      }));

    sisPromise = {
      polygons,
      reperes,
      total: stats.total,
      pages: stats.pages,
      missing: missing.length,
    };
    return sisPromise;
  }

  async function lireSis() {
    const tout = sisPromise || (await lireSisTout());
    return {
      kind: 'polygons',
      records: tout.polygons,
      count: tout.polygons.length,
      derived: {
        method:
          'polygones et multipolygones SIS 2025 publiés par le FeatureServer Géorisques (couche 8), lus par pagination complète sans plafond ; tous les anneaux et sommets conservés ; le SIS sans géométrie aux coordonnées publiées invalides est posé dans la couche de repères dédiée, au centre de sa commune (point dérivé déclaré)',
        placed: tout.polygons.length + tout.reperes.length,
        derived: tout.reperes.length,
        total: tout.total,
        note: `${tout.total.toLocaleString('fr-FR')} SIS lus en entier en ${tout.pages} pages · ${tout.polygons.length.toLocaleString('fr-FR')} polygones/multipolygones publiés posés${tout.reperes.length ? ` · ${tout.reperes.length} SIS sans géométrie ni coordonnée valide posé(s) au centre de la commune dans les repères (point dérivé déclaré)` : ''}`,
      },
    };
  }

  async function lireSisReperes() {
    const tout = sisPromise || (await lireSisTout());
    return {
      kind: 'points',
      records: tout.reperes,
      count: tout.reperes.length,
      derived: {
        method:
          'SIS 2025 sans géométrie et sans coordonnée publiée valide (x_wgs84/y_wgs84 = 0,0) : point dérivé au centre de la commune (geo.api.gouv.fr, code INSEE 44109 Nantes), déclaré dans la fiche',
        placed: 0,
        derived: tout.reperes.length,
        total: tout.reperes.length,
        note: `${tout.reperes.length} SIS sans géométrie : point(s) dérivé(s) au centre de la commune (Nantes, 44109) · géométrie absente de la source et coordonnées publiées invalides`,
      },
    };
  }

  v2.register({
    id: 'ouv-fr-sites-sols-pollues',
    label: 'Sites et sols pollués — ex-BASOL (Géorisques, points 2025)',
    unit: 'sites et sols pollués',
    source:
      'Géorisques / ministère de la Transition écologique — « Géorisques — sites et sols potentiellement pollués 2025 », FeatureServer ArcGIS, couche 6 « Localisation des sites industriels » (11 216 points)',
    license: 'Licence Ouverte 2.0 (Etalab) — Géorisques / data.gouv.fr',
    count: 11216,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.georisques.gouv.fr/',
    method:
      'pagination ArcGIS complète resultOffset/resultRecordCount=2000, orderByFields=OBJECTID, jusqu’au total returnCountOnly=11 216 ; aucun plafond ; 11 216 points publiés, aucun point dérivé',
    color: 'rgba(230,120,90,.9)',
    read: lireSitesPoints,
  });

  v2.register({
    id: 'ouv-fr-sites-sols-pollues-emprises',
    label: 'Sites et sols pollués — emprises (Géorisques, polygones 2025)',
    unit: 'emprises de sites et sols pollués',
    source:
      'Géorisques / ministère de la Transition écologique — « Géorisques — sites et sols potentiellement pollués 2025 », FeatureServer ArcGIS, couche 7 « Emprises des sites industriels » (7 468 polygones/multipolygones)',
    license: 'Licence Ouverte 2.0 (Etalab) — Géorisques / data.gouv.fr',
    count: 7468,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.georisques.gouv.fr/',
    method:
      'pagination ArcGIS complète resultOffset/resultRecordCount=2000, orderByFields=OBJECTID, jusqu’au total returnCountOnly=7 468 ; polygones et multipolygones complets, tous anneaux et sommets conservés ; aucun point dérivé',
    color: 'rgba(196,92,120,.55)',
    read: lireEmprises,
  });

  v2.register({
    id: 'ouv-fr-sis',
    label: 'Sections d’information sur les sols — SIS 2025 (Géorisques)',
    unit: 'sections d’information sur les sols',
    source:
      'Géorisques / ministère de la Transition écologique — « Géorisques — SIS 2025 », FeatureServer ArcGIS, couche 8 (5 519 SIS)',
    license: 'Licence Ouverte 2.0 (Etalab) — Géorisques / data.gouv.fr',
    count: 5519,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.georisques.gouv.fr/',
    method:
      'pagination ArcGIS complète resultOffset/resultRecordCount=2000, orderByFields=OBJECTID, jusqu’au total returnCountOnly=5 519 ; polygones/multipolygones complets, tous anneaux et sommets conservés ; 1 SIS sans géométrie aux coordonnées invalides est posé dans « SIS — repères » (point dérivé au centre de la commune, déclaré)',
    color: 'rgba(110,170,230,.5)',
    read: lireSis,
  });

  v2.register({
    id: 'ouv-fr-sis-reperes',
    label: 'SIS — repères sans géométrie (dérivés au centre de commune)',
    unit: 'repères SIS dérivés',
    source:
      'Géorisques — « SIS 2025 », FeatureServer ArcGIS couche 8 : SIS sans géométrie (`SSP00069220101`, Nantes) posé au centre de la commune',
    license: 'Licence Ouverte 2.0 (Etalab) — Géorisques / data.gouv.fr',
    count: 1,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.georisques.gouv.fr/',
    method:
      'point dérivé au centre de la commune (geo.api.gouv.fr, code INSEE 44109 Nantes) pour le SIS sans géométrie et aux x_wgs84/y_wgs84 publiés invalides (0,0) ; méthode déclarée dans la fiche',
    color: 'rgba(255,150,90,.95)',
    read: lireSisReperes,
  });
})();
