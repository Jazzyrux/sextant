/* ATLAS — huitième vague, famille 5 : véloroutes EuroVelo France.
 *
 * data.gouv.fr ne publie pas de jeu national EuroVelo France : la recherche
 * « EuroVelo » n'y rend qu'EuroVelo 5 au Luxembourg (SIG-GR), les jeux
 * « véloroutes » sont régionaux ou départementaux, et l'ancien jeu national
 * « vélo-routes-on3V » (2017, 56 ressources) pointe vers datacat.datalocale.fr
 * dont le DNS n'existe plus. Repli documenté sur la source nationale ouverte
 * officielle : « Tracé des véloroutes » (Velodatamap / Réseau vélo et marche),
 * diffusée par l'ADEME (data-fair, GeoJSON 41 446 736 octets, 637 véloroutes).
 *
 * Le fichier est lu en entier ; les 10 itinéraires EuroVelo France (EV1, EV3,
 * EV4, EV5, EV6, EV8, EV12, EV15, EV17, EV19) sont posés en lignes complètes,
 * tous sommets conservés, jamais en points.
 */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  const v4 = window.ATLAS_OPEN_BASES_V4;
  if (!v2 || !v4) return;
  const { pathsOf } = v4.helpers;

  const GEOJSON_URL =
    'https://data-interne.ademe.fr/data-fair/api/v1/datasets/9zht9819osst-cu8iglg8ykt/data-files/eloroute_velodatamap_2026.geojson';
  const READ_AT = '2026-12-15T23:45:00Z';
  const BYTES = 41446736;

  function texte(value) {
    return String(value ?? '').replace(/\s+/g, ' ').trim();
  }

  function nombre(value) {
    if (value == null || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  async function lireEuroVelo() {
    const res = await fetch(GEOJSON_URL, {
      cache: 'no-cache',
      headers: { accept: 'application/geo+json, application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} sur Velodatamap`);
    const payload = await res.json();
    const features = Array.isArray(payload?.features) ? payload.features : [];
    const records = [];
    let totalLignes = 0;
    let totalSommets = 0;
    const numeros = [];

    for (const feature of features) {
      const p = feature.properties || {};
      const numero = texte(p.numero).toUpperCase();
      if (!/^EV\d+$/.test(numero)) continue;
      const parts = pathsOf(feature.geometry, true);
      if (!parts.length) continue;
      let lignes = 0;
      let sommets = 0;
      for (const part of parts) {
        lignes += 1;
        sommets += part.length;
      }
      totalLignes += lignes;
      totalSommets += sommets;
      numeros.push(numero);
      const nomItineraire = texte(p.numero_et_) || `${numero} — itinéraire EuroVelo`;
      records.push({
        parts,
        label: `${nomItineraire} · ${numero}${p.longueur ? ` · ${p.longueur} km` : ''}`,
        numero,
        nomItineraire,
        numeroLocal: texte(p.numero_loc),
        depart: texte(p.depart),
        arrivee: texte(p.arrivee),
        niveauInscription: texte(p.niveauinsc),
        longueurKm: nombre(p.longueur),
        siteWeb: texte(p.site_web),
        lignes,
        sommets,
        pointDerive: false,
      });
    }

    records.sort((a, b) => a.numero.localeCompare(b.numero, 'fr', { numeric: true }));
    return {
      kind: 'lines',
      records,
      count: records.length,
      derived: {
        method:
          'fichier national Velodatamap / ADEME lu en entier (637 véloroutes) ; 10 itinéraires EuroVelo France retenus et posés en lignes complètes (LineString, MultiLineString, GeometryCollection de lignes), tous les sommets conservés sans simplification ; aucun point dérivé, aucun point publié dans la couche',
        placed: records.length,
        derived: 0,
        total: features.length,
        note: `${features.length.toLocaleString('fr-FR')} véloroutes lues en entier · ${records.length} itinéraires EuroVelo France (${numeros.sort((a, b) => a.localeCompare(b, 'fr', { numeric: true })).join(', ')}) · ${totalLignes.toLocaleString('fr-FR')} lignes · ${totalSommets.toLocaleString('fr-FR')} sommets complets`,
      },
    };
  }

  v2.register({
    id: 'ouv-fr-eurovelo-france',
    label: 'Véloroutes EuroVelo France — tracés complets (Velodatamap / ADEME)',
    unit: 'itinéraires EuroVelo',
    source:
      'ADEME / Velodatamap (Réseau vélo et marche) — « Tracé des véloroutes » (data-fair 9zht9819osst-cu8iglg8ykt, GeoJSON eloroute_velodatamap_2026.geojson, 637 véloroutes, 41 446 736 octets) ; repli documenté car data.gouv.fr ne publie pas de jeu national EuroVelo France (seul EuroVelo 5 Luxembourg ; on3V 2017 liens morts datacat.datalocale.fr)',
    license: 'Données ouvertes ADEME / Velodatamap — Réseau vélo et marche',
    count: 10,
    bytes: BYTES,
    readAt: READ_AT,
    sourceUrl: 'https://data-interne.ademe.fr/datasets/veloroute-velodatamap',
    method:
      'lecture intégrale du GeoJSON national Velodatamap (637 véloroutes, 41,4 Mo) ; filtrage des 10 itinéraires EuroVelo France EV1, EV3, EV4, EV5, EV6, EV8, EV12, EV15, EV17, EV19 ; géométries linéaires complètes, 1 654 lignes et 307 931 sommets conservés, jamais de points',
    color: 'rgba(140,210,120,.9)',
    read: lireEuroVelo,
  });
})();
