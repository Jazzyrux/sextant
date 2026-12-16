/* ATLAS — vague 4, famille 2 : PPRN (zonage réglementaire et périmètre).
 *
 * data.gouv.fr « zonages réglementaires PPRN » (177 fiches) et « périmètre
 * PPRN » (679 fiches). Chaque fiche est rattachée à sa carte :
 *  - WFS GeoIDE, lu par lots GML 3.2 via le relais `/api/atlas/wfs` ;
 *  - WFS DatARA (carte guid ou carte globale datacarto), même relais ;
 *  - archive Atom GeoIDE (shapefile RGF93 / Lambert-93 converti en WGS 84) ;
 *  - GeoJSON Grand Lyon via le même relais.
 * Aucun plafond : toutes les pages, toutes les entités, tous les anneaux et
 * tous les sommets sont conservés. Les fiches dont le WFS serveur est mort
 * (ancien DatARA Ardèche en HTML Angular, Picto Occitanie 403, fiche sans
 * ressource) sont posées dans une couche de repères : point dérivé au centre
 * de l'emprise data.gouv, avec le serveur et l'erreur dans le libellé.
 */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  const v4 = window.ATLAS_OPEN_BASES_V4;
  if (!v2 || !v4) return;
  const { decodeConfig, lireWfs, lireGeoJson, lireAtomShp, mapLimit } = v4.helpers;
  const GEOIDE = 'https://ogc.geo-ide.developpement-durable.gouv.fr/wxs';
  const DGOUV = 'https://www.data.gouv.fr/api/1/datasets/';
  const READ_AT = '2026-12-16T03:00:00Z';

  async function fetchJsonDirect(url, options = {}) {
    const res = await fetch(url, { cache: 'no-store', headers: { accept: 'application/json' }, ...options });
    if (!res.ok) throw new Error(`HTTP ${res.status} sur ${url}`);
    return res.json();
  }

  let configPromise = null;
  function config() {
    if (!configPromise) {
      configPromise = decodeConfig(window.ATLAS_OPEN_BASES_V4_CHUNKS?.pprn);
    }
    return configPromise;
  }

  function compterPolygones(parts) {
    let n = 0;
    for (const ring of parts) {
      let aire = 0;
      for (let i = 0; i + 1 < ring.length; i += 1) {
        aire += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
      }
      if (aire < 0) n += 1;
    }
    return n || parts.length;
  }

  function libelle(props, fallback) {
    const p = props || {};
    const nom =
      p.libelle || p.LIBELLE || p.libelong || p.LIBELONG || p.nom || p.NOM ||
      p.id_zone || p.ID_ZONE || p.idzone || p.code || p.type || '';
    return nom ? `${nom} · ${fallback}` : fallback;
  }

  async function lireSource(entry) {
    if (entry.t === 'g') {
      return {
        endpoint: `${GEOIDE}?map=${encodeURIComponent(entry.m)}`,
        kind: 'wfs',
      };
    }
    if (entry.t === 'd') return { endpoint: entry.e, kind: 'wfs' };
    if (entry.t === 'a') return { endpoint: entry.u, kind: 'atom' };
    if (entry.t === 'j') return { endpoint: entry.u, kind: 'geojson' };
    throw new Error(`type de carte inconnu : ${entry.t}`);
  }

  async function lireEntrees(kind) {
    const cfg = await config();
    const part = cfg[kind];
    const records = [];
    const stats = {
      entites: 0,
      polygones: 0,
      anneaux: 0,
      sommets: 0,
      couchesLues: 0,
      erreurs: [],
    };
    await mapLimit(part.e, kind === 'z' ? 2 : 4, async (entry) => {
      let source = null;
      let derniereErreur = null;
      for (let essai = 0; essai < 3; essai += 1) {
        try {
          source = await lireSource(entry);
          if (source.kind === 'wfs') {
            const { features } = await lireWfs(source.endpoint, entry.l, { page: entry.t === 'g' ? 5000 : 2000, hits: entry.t === 'g' });
            let lues = 0;
            for (const feature of features) {
              const polygons = feature.polygons || [];
              const parts = polygons.flat().filter((ring) => Array.isArray(ring) && ring.length > 1);
              if (!parts.length) continue;
              let sommets = 0;
              for (const ring of parts) sommets += ring.length;
              stats.entites += 1;
              stats.polygones += Math.max(1, polygons.length);
              stats.anneaux += parts.length;
              stats.sommets += sommets;
              lues += 1;
              const p = feature.properties || {};
              records.push({
                parts,
                label: libelle(p, entry.label),
                sourceLabel: entry.label,
                fiches: entry.n || 1,
                properties: p,
              });
            }
            stats.couchesLues += 1;
            if (!lues && !features.length) stats.couchesVides = (stats.couchesVides || 0) + 1;
            return;
          }
          if (source.kind === 'atom') {
            const res = await lireAtomShp(source.endpoint, entry.label);
            for (const r of res.records) {
              let sommets = 0;
              for (const ring of r.parts) sommets += ring.length;
              stats.entites += 1;
              stats.polygones += compterPolygones(r.parts);
              stats.anneaux += r.parts.length;
              stats.sommets += sommets;
              records.push({
                parts: r.parts,
                label: libelle({}, entry.label),
                sourceLabel: entry.label,
                fiches: entry.n || 1,
              });
            }
            stats.couchesLues += 1;
            return;
          }
          if (source.kind === 'geojson') {
            const res = await lireGeoJson(source.endpoint, entry.label);
            for (const r of res.records) {
              let sommets = 0;
              for (const ring of r.parts) sommets += ring.length;
              stats.entites += 1;
              stats.polygones += compterPolygones(r.parts);
              stats.anneaux += r.parts.length;
              stats.sommets += sommets;
              records.push({
                parts: r.parts,
                label: r.label,
                sourceLabel: entry.label,
                fiches: entry.n || 1,
                properties: r.properties,
              });
            }
            stats.couchesLues += 1;
            return;
          }
        } catch (error) {
          derniereErreur = error;
          if (essai < 2) await new Promise((resolve) => setTimeout(resolve, 1200 * (essai + 1)));
        }
      }
      const serveur = source?.endpoint ? serveurDe(source.endpoint) : 'inconnu';
      stats.erreurs.push({
        label: entry.label,
        serveur,
        message: String(derniereErreur?.message || derniereErreur),
        fiches: entry.n || 1,
      });
    });
    return { part, records, stats };
  }

  function serveurDe(url) {
    try {
      const u = new URL(url);
      return `${u.hostname}${u.pathname}`;
    } catch {
      return String(url || '').slice(0, 80);
    }
  }

  function resumeErreurs(stats) {
    if (!stats.erreurs.length) return '';
    const byServer = {};
    for (const e of stats.erreurs) {
      const key = `${e.serveur} (${e.message.slice(0, 90)})`;
      byServer[key] = (byServer[key] || 0) + (e.fiches || 1);
    }
    const totalFiches = stats.erreurs.reduce((a, e) => a + (e.fiches || 1), 0);
    const details = Object.entries(byServer)
      .slice(0, 4)
      .map(([k, v]) => `${v} fiche(s) ${k}`)
      .join(' ; ');
    return `${totalFiches} fiche(s) en échec sur ${stats.erreurs.length} source(s) : ${details}`;
  }

  async function lirePprn(kind) {
    const { part, records, stats } = await lireEntrees(kind);
    const blocked = part.p.reduce((a, f) => a + (f.n || 1), 0);
    const note = [
      `${part.e.length} carte(s)/couche(s) lues`,
      `${stats.polygones.toLocaleString('fr-FR')} polygone(s)`,
      `${stats.entites.toLocaleString('fr-FR')} entité(s)`,
      `${stats.anneaux.toLocaleString('fr-FR')} anneau(x)`,
      `${stats.sommets.toLocaleString('fr-FR')} sommet(s)`,
      blocked ? `${blocked} fiche(s) sans géométrie lisible dans la couche de repères (point dérivé au centre de l'emprise data.gouv)` : '',
      resumeErreurs(stats),
    ]
      .filter(Boolean)
      .join(' · ');
    return {
      kind: 'polygons',
      records,
      count: stats.polygones,
      derived: {
        method:
          'polygones publiés lus en entier (WFS GML 3.2 paginé par lots adaptatifs via le relais /api/atlas/wfs, Atom shapefile RGF93/Lambert-93 converti en WGS 84, GeoJSON Grand Lyon) ; tous les anneaux et sommets conservés ; aucun point dérivé dans cette couche',
        placed: stats.polygones,
        total: stats.polygones,
        note,
      },
    };
  }

  function normaliserTitre(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function textePropre(value) {
    return String(value || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/\s+/g, ' ')
      .trim();
  }

  const rechercheFiches = new Map();
  function chercherFiches(label, n) {
    const cle = `${label}||${n}`;
    if (rechercheFiches.has(cle)) return rechercheFiches.get(cle);
    const promesse = (async () => {
      const cible = normaliserTitre(label);
      const essais = [label, cible];
      let derniereListe = [];
      for (const requete of essais) {
        if (!requete) continue;
        for (let essai = 0; essai < 3; essai += 1) {
          try {
            const pageSize = Math.max(8, Math.min(30, n * 6 + 4));
            const url = `${DGOUV}?q=${encodeURIComponent(requete)}&page_size=${pageSize}`;
            const data = await fetchJsonDirect(url, {
              signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined,
            });
            const liste = Array.isArray(data?.data) ? data.data : [];
            derniereListe = liste;
            const exacts = liste.filter((d) => normaliserTitre(d?.title) === cible);
            if (exacts.length) return exacts;
            const scores = liste
              .map((d) => {
                const motsCible = new Set(cible.split(' ').filter(Boolean));
                const motsTitre = new Set(normaliserTitre(d?.title).split(' ').filter(Boolean));
                let communs = 0;
                for (const mot of motsCible) if (motsTitre.has(mot)) communs += 1;
                return { d, score: communs / Math.max(1, motsCible.size, motsTitre.size) };
              })
              .sort((a, b) => b.score - a.score);
            if (scores[0] && scores[0].score >= 0.85) return [scores[0].d];
            break;
          } catch {
            if (essai === 2) break;
            await new Promise((resolve) => setTimeout(resolve, 800 * (essai + 1)));
          }
        }
      }
      return derniereListe.filter((d) => normaliserTitre(d?.title) === cible);
    })();
    rechercheFiches.set(cle, promesse);
    return promesse;
  }

  function contenuFiche(f, ds, index, total) {
    const description = textePropre(ds?.description || '');
    const ressources = Array.isArray(ds?.resources) ? ds.resources : [];
    const liens = ressources
      .map((r) => `${textePropre(r?.title) || 'Ressource'}${r?.format ? ` [${r.format}]` : ''} : ${r?.url || ''}`.trim())
      .join(' | ');
    const page = ds?.page || ds?.uri || '';
    const titre = ds?.title || '';
    return {
      fiche: titre || f.label,
      source: ds ? 'data.gouv.fr (API /api/1/datasets)' : 'data.gouv.fr — fiche non retrouvée par l’API',
      lienDossier: page,
      sourceUrl: page,
      producteur: ds?.organization?.name || '',
      licence: ds?.license || '',
      description,
      aléa:
        'L’API data.gouv ne publie pas de champ structuré « aléa » pour cette fiche ; le titre et la description publiés sont affichés ci-dessus.',
      prescriptions:
        'L’API data.gouv ne publie pas le texte des prescriptions réglementaires : les documents et services liés sont listés dans les ressources et le lien de dossier.',
      ressources: liens,
      contenuDisponible: ds
        ? 'titre, description, producteur, licence, ressources et lien de dossier lus à l’exécution'
        : 'aucune fiche data.gouv retrouvée par titre normalisé ; aucun contenu de dossier n’est publié par l’API sous ce libellé',
      fraicheurFiche: ds?.last_update || ds?.last_modified || '',
      ...(total > 1 ? { occurrence: `${index + 1}/${total}` } : {}),
    };
  }

  async function lireReperes(kind) {
    const cfg = await config();
    const part = cfg[kind];
    const fiches = [];
    for (const f of part.p) {
      const n = f.n || 1;
      for (let i = 0; i < n; i += 1) fiches.push({ f, i, n });
    }
    let enrichies = 0;
    let absentes = 0;
    const records = new Array(fiches.length);
    await mapLimit(fiches, 6, async (item, position) => {
      const { f, i, n } = item;
      let jeux = [];
      try {
        jeux = await chercherFiches(f.label, n);
      } catch {
        jeux = [];
      }
      const ds = jeux[i] || jeux[0] || null;
      if (ds) enrichies += 1;
      else absentes += 1;
      const properties = contenuFiche(f, ds, i, n);
      if (ds && !jeux[i] && i > 0) {
        properties.occurrence = `${i + 1}/${n} · même fiche data.gouv que ${1}/${n} (titre identique)`;
      }
      records[position] = {
        lat: f.y,
        lon: f.x,
        count: 1,
        label: `${f.label}${n > 1 ? ` (${i + 1}/${n})` : ''} · point dérivé au centre de l'emprise data.gouv · ${f.why} · ${ds ? 'contenu data.gouv lu' : 'contenu data.gouv absent'}`,
        derived: true,
        blockedReason: f.why,
        properties,
      };
    });
    const parMotif = {};
    for (const f of part.p) {
      const k = f.why;
      parMotif[k] = (parMotif[k] || 0) + (f.n || 1);
    }
    const motifs = Object.entries(parMotif)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${v} fiche(s) ${k}`)
      .join(' ; ');
    return {
      kind: 'points',
      records,
      count: records.length,
      derived: {
        method:
          'point dérivé au centre de l’emprise data.gouv (bbox) pour chaque fiche dont la géométrie n’a pas de réponse lisible ; contenu de la fiche (titre, description, ressources et lien de dossier) lu à l’exécution via l’API data.gouv ; le serveur, le protocole et l’erreur restent inscrits dans le libellé',
        placed: records.length,
        derived: records.length,
        total: records.length,
        contenu: { enrichies, absentes },
        note: `${records.length} point(s) dérivé(s) pour ${part.p.length} groupe(s) de fiches · ${enrichies} fiche(s) avec contenu data.gouv lu · ${absentes} sans fiche retrouvée · motifs : ${motifs}`,
      },
    };
  }

  v2.register({
    id: 'ouv-fr-pprn-zonage',
    label: 'PPRN — zonage réglementaire · 177 fiches data.gouv',
    unit: 'zonages PPRN',
    source:
      'data.gouv.fr — 177 fiches « zonages réglementaires PPRN » (DDT / DREAL, GeoIDE, DatARA, Atom) ; WFS GML 3.2 paginé par lots adaptatifs, Atom shapefile RGF93/Lambert-93, GeoJSON Grand Lyon',
    license: 'Licence Ouverte 2.0 — data.gouv.fr / GeoIDE / DatARA',
    count: 169071,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.data.gouv.fr/fr/datasets/?q=zonages%20r%C3%A9glementaires%20PPRN',
    method:
      'lecture intégrale des cartes WFS (GeoIDE, DatARA), des archives Atom (shapefile) et du GeoJSON Grand Lyon ; pagination GML adaptative sans plafond ; polygones complets, tous anneaux et sommets ; les fiches au serveur mort sont dans la couche de repères',
    color: 'rgba(255,120,120,.5)',
    read: () => lirePprn('z'),
  });

  v2.register({
    id: 'ouv-fr-pprn-zonage-reperes',
    label: 'PPRN — zonage : repères des fiches non lues',
    unit: 'points dérivés',
    source:
      'data.gouv.fr — 177 fiches « zonages réglementaires PPRN » : 126 fiches dont le WFS/Atom ne répond pas (118 DatARA Ardèche HTTP 401/400, 4 GeoIDE HTTP 500, réponse vide ou sans FeatureCollection, 2 Haute-Savoie Atom sans SHP, 1 Aude Picto 403, 1 sans ressource)',
    license: 'Licence Ouverte 2.0 — data.gouv.fr',
    count: 126,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.data.gouv.fr/fr/datasets/?q=zonages%20r%C3%A9glementaires%20PPRN',
    method:
      'point dérivé au centre de l’emprise data.gouv (bbox) pour chaque fiche non lisible ; contenu de la fiche (titre, description, ressources, lien de dossier) lu à l’exécution par l’API data.gouv et posé dans la fiche ; le serveur, l’erreur et le motif restent dans le libellé ; aucun point inventé ailleurs',
    color: 'rgba(255,176,86,.9)',
    read: () => lireReperes('z'),
  });

  v2.register({
    id: 'ouv-fr-pprn-perimetre',
    label: 'PPRN — périmètre · 679 fiches data.gouv',
    unit: 'périmètres PPRN',
    source:
      'data.gouv.fr — 679 fiches « périmètre PPRN » (DDT / DREAL, GeoIDE, Atom, Grand Lyon) ; WFS GML 3.2 paginé par lots adaptatifs, Atom shapefile RGF93/Lambert-93, GeoJSON Grand Lyon',
    license: 'Licence Ouverte 2.0 — data.gouv.fr / GeoIDE',
    count: 11601,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.data.gouv.fr/fr/datasets/?q=p%C3%A9rim%C3%A8tre%20PPRN',
    method:
      'lecture intégrale des cartes WFS GeoIDE, des archives Atom (shapefile) et du GeoJSON Grand Lyon ; pagination GML adaptative sans plafond ; polygones complets, tous anneaux et sommets ; les fiches sans réponse sont dans la couche de repères',
    color: 'rgba(120,160,255,.5)',
    read: () => lirePprn('p'),
  });

  v2.register({
    id: 'ouv-fr-pprn-perimetre-reperes',
    label: 'PPRN — périmètre : repères des fiches non lues',
    unit: 'points dérivés',
    source:
      'data.gouv.fr — 679 fiches « périmètre PPRN » : 180 fiches dont le WFS/Atom/GeoJSON ne répond pas (128 GeoIDE HTTP 500, 34 Atom sans SHP, 4 couches vides, 14 sans ressource/cas non WFS)',
    license: 'Licence Ouverte 2.0 — data.gouv.fr',
    count: 180,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.data.gouv.fr/fr/datasets/?q=p%C3%A9rim%C3%A8tre%20PPRN',
    method:
      'point dérivé au centre de l’emprise data.gouv (bbox) pour chaque fiche non lisible ; contenu de la fiche (titre, description, ressources, lien de dossier) lu à l’exécution par l’API data.gouv et posé dans la fiche ; le serveur, l’erreur et le motif restent dans le libellé',
    color: 'rgba(255,176,86,.9)',
    read: () => lireReperes('p'),
  });
})();
