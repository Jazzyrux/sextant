/* ATLAS — huitième vague, famille 4 : réseaux de chaleur (France Chaleur
 * Urbaine, data.gouv.fr).
 *
 * Le ZIP national `171126-opendata-fcu.zip` (61 716 436 octets) est lu en
 * entier, sans plafond : `reseaux_de_chaleur.geojson` (1 035 réseaux,
 * 267 724 lignes, 2 217 548 sommets, géométries complètes) et
 * `reseaux_de_chaleur_sans_traces.geojson` (217 réseaux sans tracé, posés au
 * point publié). Les coordonnées sources sont en Lambert-93 (EPSG:2154) et
 * sont converties en WGS 84 sans retirer aucun sommet.
 */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  if (!v2) return;
  const { readBytes, zipEntries } = v2.helpers;

  const ZIP_URL =
    'https://static.data.gouv.fr/resources/traces-des-reseaux-de-chaleur-et-de-froid/20261117-082835/171126-opendata-fcu.zip';
  const READ_AT = '2026-12-15T23:30:00Z';
  const BYTES = 61716436;

  // Inverse Lambert-93 (RGF93) → WGS 84, même paramétrage que la vague 4 ;
  // cinq itérations suffisent (écart < 1e-10 degré) pour 2,2 millions de
  // sommets sans bloquer le navigateur.
  const L93 = {
    n: 0.725607765,
    c: 11754255.426096,
    xs: 700000,
    ys: 12655612.0499,
    e: 0.0818191910435,
    l0: (3 * Math.PI) / 180,
  };

  function lambert93VersWgs84(x, y) {
    const dx = x - L93.xs;
    const dy = y - L93.ys;
    const r = Math.sqrt(dx * dx + dy * dy);
    if (!Number.isFinite(r) || r === 0) return null;
    const gamma = Math.atan(-dx / dy);
    const lambda = L93.l0 + gamma / L93.n;
    const l = -Math.log(r / L93.c) / L93.n;
    const el = Math.exp(l);
    let phi = 2 * Math.atan(el) - Math.PI / 2;
    for (let i = 0; i < 5; i += 1) {
      const s = Math.sin(phi);
      const q = Math.exp((L93.e * Math.log((1 + L93.e * s) / (1 - L93.e * s))) / 2);
      phi = 2 * Math.atan(q * el) - Math.PI / 2;
    }
    const lon = (lambda * 180) / Math.PI;
    const lat = (phi * 180) / Math.PI;
    return Number.isFinite(lon) && Number.isFinite(lat) ? [lon, lat] : null;
  }

  function convertirEnPlace(pair) {
    if (!Array.isArray(pair) || pair.length < 2) return null;
    const x = Number(pair[0]);
    const y = Number(pair[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    const point = lambert93VersWgs84(x, y);
    if (!point) return null;
    pair[0] = point[0];
    pair[1] = point[1];
    return pair;
  }

  function texte(value) {
    const text = String(value ?? '').replace(/\s+/g, ' ').trim();
    return text === 'None' || text === 'undefined' ? '' : text;
  }

  function nombre(value) {
    const text = String(value ?? '').trim();
    if (!text || text === 'None' || text === 'NaN') return null;
    const n = Number(text.replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }

  function proprietesReseau(p) {
    return {
      identifiantReseau: texte(p['Identifiant reseau']),
      nomReseau: texte(p.nom_reseau),
      communes: texte(p.communes),
      departement: texte(p.departement),
      region: texte(p.region),
      maitreOuvrage: texte(p.MO),
      gestionnaire: texte(p.Gestionnaire),
      classe: texte(p['reseaux classes']),
      anneeCreation: texte(p.annee_creation),
      longueurReseau: nombre(p.longueur_reseau),
      nbPdl: nombre(p.nb_pdl),
      tauxEnRR: nombre(p['Taux EnR&R']),
      contenuCO2: nombre(p['contenu CO2']),
      productionMWh: nombre(p.production_totale_MWh),
      puissanceMW: nombre(p.puissance_totale_MW),
    };
  }

  function libelle(p) {
    const id = texte(p['Identifiant reseau']);
    const nom = texte(p.nom_reseau) || 'Réseau de chaleur';
    const communes = texte(p.communes);
    const departement = texte(p.departement);
    return `${id ? `${id} · ` : ''}${nom}${communes ? ` · ${communes}` : ''}${departement ? ` (${departement})` : ''}`;
  }

  let zipPromise = null;

  async function lireArchive() {
    if (!zipPromise) {
      zipPromise = (async () => {
        const buffer = await readBytes(ZIP_URL);
        const entries = await zipEntries(
          buffer,
          (name) =>
            name === 'reseaux_de_chaleur.geojson' ||
            name === 'reseaux_de_chaleur_sans_traces.geojson',
        );
        const decode = (name) => {
          const bytes = entries.get(name);
          if (!bytes) throw new Error(`entrée absente du ZIP FCU : ${name}`);
          return JSON.parse(new TextDecoder('utf-8').decode(bytes));
        };
        const lignes = decode('reseaux_de_chaleur.geojson');
        const sansTraces = decode('reseaux_de_chaleur_sans_traces.geojson');
        entries.clear();
        return { lignes, sansTraces };
      })();
    }
    return zipPromise;
  }

  async function lireReseauxChaleur() {
    const { lignes } = await lireArchive();
    const features = Array.isArray(lignes.features) ? lignes.features : [];
    const records = [];
    let totalLignes = 0;
    let totalSommets = 0;
    let lignesVides = 0;
    for (const feature of features) {
      const p = feature.properties || {};
      const geometry = feature.geometry;
      const parts = [];
      if (geometry && geometry.type === 'MultiLineString' && Array.isArray(geometry.coordinates)) {
        for (const line of geometry.coordinates) {
          if (!Array.isArray(line)) continue;
          const converted = [];
          for (const pair of line) {
            const point = convertirEnPlace(pair);
            if (point) converted.push(point);
          }
          if (converted.length > 1) {
            parts.push(converted);
            totalLignes += 1;
            totalSommets += converted.length;
          }
        }
      } else if (geometry && geometry.type === 'LineString' && Array.isArray(geometry.coordinates)) {
        const converted = [];
        for (const pair of geometry.coordinates) {
          const point = convertirEnPlace(pair);
          if (point) converted.push(point);
        }
        if (converted.length > 1) {
          parts.push(converted);
          totalLignes += 1;
          totalSommets += converted.length;
        }
      }
      if (!parts.length) {
        lignesVides += 1;
        continue;
      }
      records.push({
        parts,
        label: libelle(p),
        ...proprietesReseau(p),
        pointDerive: false,
      });
    }
    return {
      kind: 'lines',
      records,
      count: records.length,
      derived: {
        method:
          'ZIP national France Chaleur Urbaine lu en entier (reseaux_de_chaleur.geojson) ; géométries MultiLineString complètes converties de Lambert-93 (EPSG:2154) en WGS 84 ; tous les sommets conservés, aucune simplification ; aucun point dérivé',
        placed: records.length,
        derived: 0,
        total: features.length,
        note: `${features.length.toLocaleString('fr-FR')} réseaux lus en entier · ${totalLignes.toLocaleString('fr-FR')} lignes · ${totalSommets.toLocaleString('fr-FR')} sommets (Lambert-93 → WGS 84)${lignesVides ? ` · ${lignesVides} réseau(x) sans ligne` : ''}`,
      },
    };
  }

  async function lireReseauxSansTraces() {
    const { sansTraces } = await lireArchive();
    const features = Array.isArray(sansTraces.features) ? sansTraces.features : [];
    const records = [];
    for (const feature of features) {
      const p = feature.properties || {};
      const geometry = feature.geometry;
      const coords = geometry && geometry.type === 'Point' ? geometry.coordinates : null;
      if (!Array.isArray(coords) || coords.length < 2) continue;
      const point = lambert93VersWgs84(Number(coords[0]), Number(coords[1]));
      if (!point) continue;
      records.push({
        lat: point[1],
        lon: point[0],
        count: 1,
        label: `${libelle(p)} · réseau sans tracé`,
        ...proprietesReseau(p),
        pointDerive: false,
      });
    }
    return {
      kind: 'points',
      records,
      count: records.length,
      derived: {
        method:
          'points publiés par France Chaleur Urbaine pour les réseaux sans tracé (reseaux_de_chaleur_sans_traces.geojson, Point en Lambert-93 EPSG:2154), convertis en WGS 84 ; aucun point dérivé',
        placed: records.length,
        derived: 0,
        total: features.length,
        note: `${features.length.toLocaleString('fr-FR')} réseaux sans tracé lus en entier · ${records.length.toLocaleString('fr-FR')} points publiés posés (Lambert-93 → WGS 84)`,
      },
    };
  }

  v2.register({
    id: 'ouv-fr-reseaux-chaleur',
    label: 'Réseaux de chaleur — tracés complets (France Chaleur Urbaine)',
    unit: 'réseaux de chaleur',
    source:
      'data.gouv.fr / France Chaleur Urbaine — « Tracés des réseaux de chaleur et de froid » (64f05d3568e4d575eb454ffe), ZIP national 171126-opendata-fcu.zip, couche reseaux_de_chaleur.geojson (1 035 réseaux)',
    license: 'Licence Ouverte 2.0 (Etalab) — France Chaleur Urbaine / data.gouv.fr',
    count: 1035,
    bytes: BYTES,
    readAt: READ_AT,
    sourceUrl: 'https://www.data.gouv.fr/fr/datasets/64f05d3568e4d575eb454ffe/',
    method:
      'ZIP national complet lu en entier (61,7 Mo) ; 1 035 réseaux MultiLineString, 267 724 lignes et 2 217 548 sommets conservés sans simplification ; conversion complète Lambert-93 (EPSG:2154) → WGS 84 ; aucun point dérivé',
    color: 'rgba(240,130,90,.85)',
    read: lireReseauxChaleur,
  });

  v2.register({
    id: 'ouv-fr-reseaux-chaleur-sans-traces',
    label: 'Réseaux de chaleur sans tracé (points publiés France Chaleur Urbaine)',
    unit: 'réseaux de chaleur sans tracé',
    source:
      'data.gouv.fr / France Chaleur Urbaine — « Tracés des réseaux de chaleur et de froid », ZIP national 171126-opendata-fcu.zip, couche reseaux_de_chaleur_sans_traces.geojson (217 points)',
    license: 'Licence Ouverte 2.0 (Etalab) — France Chaleur Urbaine / data.gouv.fr',
    count: 217,
    bytes: BYTES,
    readAt: READ_AT,
    sourceUrl: 'https://www.data.gouv.fr/fr/datasets/64f05d3568e4d575eb454ffe/',
    method:
      '217 réseaux sans tracé lus dans le ZIP national ; points publiés en Lambert-93 convertis en WGS 84 ; aucun point dérivé',
    color: 'rgba(255,180,90,.95)',
    read: lireReseauxSansTraces,
  });
})();
