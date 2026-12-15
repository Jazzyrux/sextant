/* ATLAS — huitième vague, famille 1 : monuments historiques (base POP /
 * Mérimée, data.gouv.fr).
 *
 * Le CSV national POP `merimee.csv` (46 785 notices, 100 227 312 octets) est
 * lu en continu jusqu'à la dernière ligne. Les notices qui publient des
 * coordonnées WGS 84 valides sont posées au point publié. Les notices sans
 * coordonnée sont posées au centre de leur commune (geo.api.gouv.fr ; table
 * de repli pour les anciennes communes fusionnées), avec la mention « point
 * dérivé au centre de la commune » dans la fiche. Le CSV POP ne publie pas de
 * géométrie parcellaire : le champ `Cadastre` est une référence textuelle,
 * conservée dans la fiche, sans polygone parcellaire associé dans la source.
 *
 * Le CSV est servi sans CORS par le stockage S3 de la Culture : dans le
 * navigateur la lecture passe par le relais `/api/atlas/wfs?url=…` du Worker.
 */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  const v4 = window.ATLAS_OPEN_BASES_V4;
  if (!v2 || !v4) return;
  const { streamCsv, readJson } = v2.helpers;
  const { decodeConfig } = v4.helpers;

  const MERIMEE_URL = 'https://ministere-culture.s3.sbg.io.cloud.ovh.net/POP/merimee.csv';
  const COMMUNES_URL = 'https://geo.api.gouv.fr/communes?fields=nom,code,centre,departement&format=json';
  const RELAIS = '/api/atlas/wfs?url=';
  const READ_AT = '2026-12-15T22:30:00Z';
  const BYTES = 100227312;
  // Anciennes communes fusionnées et homonymes (101 notices) : centre de la
  // commune historique, géocodé une fois et embarqué (gzip + base64) pour ne
  // pas dépendre d'un appel par notice. Clé = référence POP, [lat, lon].
  const OLD_COMMUNES =
    'H4sIAInAIWsC/4WXS7LdNgxE9+LxtYr4A5llB5mnvJJU9p4GSUl0VeznoXUuCQINNN4/3/76c4yR7Ozf/vhb9SqWKvuMqyR9yI/PTaTJJiwqm4ggLX2JGtSEXSpsGiBsDJZ4CNOKJvIiCYtPXBxCmQ/gOHoBKYKzP3wpmRI9RLnIItjFxD/fGbd42oNU7FviGkOo6EMXjhLeAA0qnYBfzvigH0SsIVYPkea+jpCQwfX5TteIVM4XKRsLMYpixWuHUTEfRO5DNEeSfr6PS3E01YnsUJGx4TbvIQ3VBylkcCHs6Ux9itug4yIg+yKPIuVGkoPED0R4x1IU2QRxDPuJ0EUE52BrpMRL7UD0iTYzZiiMcJ/cTyR3KBWzPIjWiesgYkcSg2TdI64UJ1E7s1CJJzKLR2meRNIXBNFOCYSonVZiO16CiPbnkurfo8jjp9/LuJ/qw2VGqYYEnMhOmKsHrYcAyPMa5zsbXfhZmCEo+4ns8hqLz9JxMNUhAKodCqSYMUMJTSc5kX3P7N2+JdA+fgLye4BZb5VZ2JaQ5xkpG90pKYldWihbT4S/RrZA8FptBIrnEXHGcqdE0Cu+ZAbgfDCivPuTMClmTszHmXuMlvsilGdKHi2bRwsjxK1nqsqcj1aOHEeR9SnyLyuotmNJhGIzlqT+8CKudwmD0LmNmOBNdCK+5poYWitmh2LW1XMKDYy5NbYgMu5JQP1oPP9FUNRGCo9u8TXCPFDzF7FVxkJlXHOONnQihumBuO5TUMdJcCLl8RIYRPsQRe0mYsGYgyci9z2J/7ij5ROJcZ8CMUgjmOTDTqK+CjaJt2VYCEKB5DCTXm2D4E0wKhTd7a544knoNhU1IZreNmB4eRC1ic5IyiIG/0TojmMwZuJULRxDXqJ8lxgSc/KeWvC2M2co1CI8IFWfDmpJb6Qkd/u02ZB8/OopHm9pyJdKqnsGD5tacx6vu1GE1DLqHihwHb5alm8LwiFIFgGbzo8it2+UOdZHvxgN6vgKxcpREgC2fz3abPv3gqceBFvsVaEKjoRnjJaYHsRKlnUSFSPar4R4XmNkVHC3pmCHmPoaJvk2TBOPCeB4XSXBxPADsS86E1Yn9MxfWrMmYbnxhIKmL185x2hAXVA3RmEHv4SN+q3UQSwd/7LpmtjbU3Alktaul9jFTmKvT6hqEDdRmAP+EnHHQY6VB6uRI5zziLjDcEJH5wx0QDCTgCvO4jQhnUuF0CEjgG4nUYuQ3sC8CQzVvcWRjl7kxm9ECrr/bRGp9viAEKDKlXOt+b3uPQIeX9MCSnQvPQuh+vWKtgh5NieKMb0Vm42O8xDZHRcooi/DUrrX2o08oeheFrBiorkO5F6d/m/rWcS9LTp0Pp1zIL92AHXvpBh5NR+sPWBWWm2mhLYOURiZ098xDEVOYmvIejWe91Qq7e14IboRLHOww7k8BbaofYrMB8u9xxvfxol1b4XiNC/ao0xhYta5n45kJ5FbrHCQtR337lEHwTsSzAuuab5Yx2wb3kJ0H6KMRa1nO8aluhyE03vN9FUu3LPOwJiNW0ntIDNUvoQg6JtowbLdf5b01t4E4+8C3wTPa35D+Ix0Sx6DEIVtB7H+u+vHv/8BGif6RYUNAAA=';

  function direct() {
    return !(typeof window !== 'undefined' && window.location && /^https?:$/.test(window.location.protocol));
  }

  function fold(value) {
    return String(value || '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  }

  function validPoint(lon, lat) {
    return (
      Number.isFinite(lon) &&
      Number.isFinite(lat) &&
      Math.abs(lat) <= 90 &&
      Math.abs(lon) <= 180 &&
      !(lon === 0 && lat === 0)
    );
  }

  function communeCentre(entry) {
    const point = entry && entry.centre && entry.centre.coordinates;
    if (!Array.isArray(point) || point.length < 2) return null;
    const lon = Number(point[0]);
    const lat = Number(point[1]);
    return validPoint(lon, lat) ? [lon, lat] : null;
  }

  async function readMonuments() {
    const csvUrl = direct() ? MERIMEE_URL : `${RELAIS}${encodeURIComponent(MERIMEE_URL)}`;
    let head = null;
    let rows = 0;
    let sourcePlaced = 0;
    const records = [];
    const missing = [];

    await streamCsv(
      csvUrl,
      '|',
      (row) => {
        if (!head) {
          head = new Map(
            row.map((name, index) => [String(name || '').replace(/^\uFEFF/, '').trim(), index]),
          );
          return;
        }
        rows += 1;
        const col = (name) => {
          const index = head.get(name);
          return index == null ? '' : String(row[index] ?? '').trim();
        };
        const reference = col('Reference');
        const titre =
          col('Titre_editorial_de_la_notice') ||
          col('Denomination_de_l_edifice') ||
          'Monument historique';
        const commune = col('Commune_forme_editoriale') || col('Commune_forme_index');
        const departement = col('Departement_en_lettres');
        const codeInsee = col('COG_Insee_lors_de_la_protection');
        const protection = col('Date_et_typologie_de_la_protection');
        const cadastre = col('Cadastre');
        const source = col('coordonnees_au_format_WGS84');
        const baseLabel = `${reference}${reference ? ' · ' : ''}${titre}${commune ? ` · ${commune}` : ''}${protection ? ` · ${protection}` : ''}`;
        const record = {
          reference,
          titre,
          commune,
          departement,
          region: col('Region'),
          codeInsee,
          protection,
          natureProtection: col('Nature_de_la_protection'),
          statutJuridique: col('Statut_juridique_de_l_edifice'),
          datation: col('Datation_de_l_edifice'),
          auteur: col('Auteur_de_l_edifice'),
          adresse: col('Adresse_forme_editoriale'),
          cadastre,
          precisionLocalisation: col('Precision_de_la_localisation'),
          lat: 0,
          lon: 0,
          count: 1,
          label: baseLabel,
          pointDerive: false,
        };
        let lon = null;
        let lat = null;
        if (source) {
          const parts = source.split(',');
          if (parts.length >= 2) {
            lat = Number(parts[0].replace(',', '.').trim());
            lon = Number(parts[1].replace(',', '.').trim());
          }
        }
        if (validPoint(lon, lat)) {
          record.lat = lat;
          record.lon = lon;
          records.push(record);
          sourcePlaced += 1;
        } else {
          record.sourceCoordonnees = source;
          missing.push(record);
        }
      },
      { cache: 'no-cache' },
    );

    let derived = 0;
    let unresolved = 0;
    if (missing.length) {
      const centres = new Map();
      const parNom = new Map();
      const parNomDepartement = new Map();
      try {
        const communes = await readJson(COMMUNES_URL);
        for (const entry of Array.isArray(communes) ? communes : []) {
          const centre = communeCentre(entry);
          if (!centre) continue;
          if (entry.code) centres.set(String(entry.code), centre);
          const nom = fold(entry.nom);
          const departement = fold(entry.departement?.nom || entry.codeDepartement || '');
          if (nom && departement && !parNomDepartement.has(`${nom}|${departement}`)) {
            parNomDepartement.set(`${nom}|${departement}`, centre);
          }
          if (nom) {
            if (!parNom.has(nom)) parNom.set(nom, centre);
            else if (parNom.get(nom) !== centre) parNom.set(nom, null);
          }
        }
      } catch (error) {
        console.warn('ATLAS monuments : centres de communes indisponibles', error);
      }
      const oldCommunes = await decodeConfig(OLD_COMMUNES).catch(() => ({}));
      for (const record of missing) {
        let centre = null;
        for (const code of String(record.codeInsee || '').split(/[;,\s/]+/)) {
          if (code && centres.has(code)) {
            centre = centres.get(code);
            break;
          }
        }
        if (!centre && record.commune) {
          const nom = fold(record.commune);
          const departement = fold(record.departement);
          centre = parNomDepartement.get(`${nom}|${departement}`) || parNom.get(nom) || null;
          if (!centre) {
            const reversed = record.commune.match(/^(.*)\s+\((.+)\)$/);
            if (reversed) {
              const retourne = fold(`${reversed[2]} ${reversed[1]}`);
              centre = parNomDepartement.get(`${retourne}|${departement}`) || parNom.get(retourne) || null;
            }
          }
        }
        if (!centre && record.reference && Array.isArray(oldCommunes[record.reference])) {
          const [lat, lon] = oldCommunes[record.reference];
          if (validPoint(lon, lat)) centre = [lon, lat];
        }
        if (!centre) {
          unresolved += 1;
          continue;
        }
        record.lon = centre[0];
        record.lat = centre[1];
        record.pointDerive = true;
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
          'notices localisées par coordonnées WGS 84 publiées (champ coordonnees_au_format_WGS84) ; pour les notices sans coordonnée, point dérivé au centre de la commune (code INSEE ou nom de commune via geo.api.gouv.fr, table de repli des anciennes communes fusionnées) ; le CSV POP ne publie pas de géométrie parcellaire (champ Cadastre textuel seul)',
        placed: sourcePlaced,
        derived,
        total: rows,
        note: `${rows.toLocaleString('fr-FR')} notices POP/Mérimée lues en entier · ${sourcePlaced.toLocaleString('fr-FR')} points publiés (coordonnées WGS 84) · ${derived.toLocaleString('fr-FR')} points dérivés au centre de la commune${unresolved ? ` · ${unresolved} sans localisation` : ''} · aucune géométrie parcellaire dans la source (référence Cadastre conservée dans la fiche)`,
      },
    };
  }

  v2.register({
    id: 'ouv-fr-monuments-historiques',
    label: 'Monuments historiques — base POP / Mérimée (data.gouv.fr)',
    unit: 'monuments historiques',
    source:
      'data.gouv.fr / ministère de la Culture — base POP Mérimée, export national CSV merimee.csv (46 785 notices), lu en continu jusqu’à la dernière ligne',
    license: 'Licence Ouverte 2.0 (Etalab) — ministère de la Culture / POP',
    count: 46785,
    bytes: BYTES,
    readAt: READ_AT,
    sourceUrl:
      'https://www.data.gouv.fr/fr/datasets/3a52af4a-f9da-4dcc-8110-b07774dfb3bc/',
    method:
      'lecture intégrale du CSV national POP Mérimée (46 785 notices, séparateur |) ; 44 517 points publiés (coordonnées WGS 84) ; 2 268 points dérivés au centre de la commune (geo.api.gouv.fr + repli anciennes communes), déclarés dans la fiche ; pas de géométrie parcellaire publiée par la source (référence Cadastre textuelle seulement)',
    color: 'rgba(240,190,120,.9)',
    read: readMonuments,
  });
})();
