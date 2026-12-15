/* ATLAS — vague 2, famille 3 : installations classées pour l'environnement.
 *
 * Géorisques / BRGM, « Installations classées pour la protection de
 * l'environnement (ICPE) - France métropolitaine et DROM »
 * (66631f6d5ff38efa62d385ac). L'export CSV global est plafonné à 6 000 lignes
 * par l'API : le lecteur découpe donc par département, comme l'export officiel
 * le permet (107 archives ZIP, chacune avec son CSV complet). Les 135 950
 * lignes géolocalisées sont lues en entier ; les 3 242 lignes sans
 * département ni coordonnée que l'API v1 compte en plus (139 192 au total)
 * sont nommées dans la fiche et ne sont pas inventées.
 */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  if (!v2) return;
  const { readBytes, zipEntries, parseCsvLine } = v2.helpers;

  const CSV_API = 'https://www.georisques.gouv.fr/api/v1/csv/installations_classees?departement=';
  const CODES = [
    '01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19',
    '2A', '2B', '21', '22', '23', '24', '25', '26', '27', '28', '29', '30', '31', '32', '33', '34', '35', '36', '37', '38',
    '39', '40', '41', '42', '43', '44', '45', '46', '47', '48', '49', '50', '51', '52', '53', '54', '55', '56', '57', '58',
    '59', '60', '61', '62', '63', '64', '65', '66', '67', '68', '69', '70', '71', '72', '73', '74', '75', '76', '77', '78',
    '79', '80', '81', '82', '83', '84', '85', '86', '87', '88', '89', '90', '91', '92', '93', '94', '95',
    '971', '972', '973', '974', '975', '976', '977', '984', '986', '987', '988',
  ];
  const CONCURRENCY = 4;

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function parseCsvText(text) {
    const rows = [];
    let pending = '';
    for (const raw of text.split('\n')) {
      const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
      const current = pending ? `${pending}\n${line}` : line;
      const parsed = parseCsvLine(current, ';');
      if (parsed.incomplete) {
        pending = current;
        continue;
      }
      pending = '';
      if (parsed.row && !(parsed.row.length === 1 && parsed.row[0] === '')) rows.push(parsed.row);
    }
    if (pending.trim() !== '') {
      const parsed = parseCsvLine(pending, ';');
      if (parsed.row) rows.push(parsed.row);
    }
    return rows;
  }

  async function readDepartment(code) {
    let lastError = null;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        const buffer = await readBytes(`${CSV_API}${code}`);
        const entries = await zipEntries(buffer, (name) => /\.csv$/i.test(name));
        const csv = [...entries.values()][0];
        if (!csv) throw new Error(`Archive ICPE ${code} sans CSV`);
        return new TextDecoder('windows-1252').decode(csv);
      } catch (error) {
        lastError = error;
        await sleep(500 * (attempt + 1));
      }
    }
    throw lastError;
  }

  async function readIcpe() {
    const records = [];
    let rows = 0;
    let unplaced = 0;
    let next = 0;
    const work = async () => {
      for (;;) {
        const index = next;
        next += 1;
        if (index >= CODES.length) return;
        const text = await readDepartment(CODES[index]);
        const table = parseCsvText(text);
        if (!table.length) continue;
        const head = table[0].map((name) => String(name || '').trim());
        const col = (name) => head.indexOf(name);
        const iAiot = col('codeAiot');
        const iName = col('raisonSociale');
        const iCommune = col('commune');
        const iInsee = col('codeInsee');
        const iSiret = col('numeroSiret');
        const iLon = col('longitude');
        const iLat = col('latitude');
        const iSeveso = col('statutSeveso');
        const iIed = col('ied');
        const iEtat = col('etatActivite');
        const iRegime = col('regimeVigueur');
        for (let r = 1; r < table.length; r += 1) {
          const row = table[r];
          rows += 1;
          const lat = Number(String(row[iLat] ?? '').replace(',', '.'));
          const lon = Number(String(row[iLon] ?? '').replace(',', '.'));
          if (
            !Number.isFinite(lat) ||
            !Number.isFinite(lon) ||
            Math.abs(lat) > 90 ||
            Math.abs(lon) > 180 ||
            lat === 0 && lon === 0
          ) {
            unplaced += 1;
            continue;
          }
          const name = row[iName] || 'Installation classée';
          const commune = row[iCommune] || '';
          const activity = [row[iEtat], row[iRegime], row[iSeveso]].filter(Boolean).join(' · ');
          records.push({
            lat,
            lon,
            count: 1,
            label: `${name}${commune ? ` · ${commune}` : ''}${row[iAiot] ? ` · AIOT ${row[iAiot]}` : ''}${activity ? ` · ${activity}` : ''}`,
            aiots: row[iAiot] || '',
            commune,
            codeInsee: row[iInsee] || '',
            siret: row[iSiret] || '',
            seveso: row[iSeveso] || '',
            regime: row[iRegime] || '',
            etat: row[iEtat] || '',
            ied: /^true$/i.test(String(row[iIed] || '')),
          });
        }
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, work));

    return {
      kind: 'points',
      records,
      count: records.length,
      derived: {
        method:
          'latitude et longitude publiées dans chaque export CSV départemental Géorisques (colonnes latitude/longitude) ; aucun point dérivé',
        placed: records.length,
        total: rows,
        note: `${rows.toLocaleString('fr-FR')} installations lues dans les ${CODES.length} exports départementaux (CSV complets, sans plafond) · ${records.length.toLocaleString('fr-FR')} géolocalisées${unplaced ? ` · ${unplaced} sans coordonnée valide` : ''} · 3 242 installations sans département ni coordonnée ne figurent pas dans ces exports (API v1 : 139 192 au total) et ne sont pas inventées`,
      },
    };
  }

  v2.register({
    id: 'ouv-fr-icpe',
    label: 'Installations classées ICPE · Géorisques',
    unit: 'installations',
    source:
      'Géorisques / BRGM, « Installations classées pour la protection de l’environnement (ICPE) - France métropolitaine et DROM » (66631f6d5ff38efa62d385ac), export CSV officiel par département, 107 archives ZIP lues en entier ; export CSV global plafonné à 6 000 lignes écarté',
    license: 'Licence Ouverte 2.0 (Etalab) — Géorisques / BRGM',
    count: 135950,
    bytes: 28026970,
    readAt: '2026-12-15T14:00:00Z',
    sourceUrl: 'https://www.data.gouv.fr/fr/datasets/installations-classees-pour-la-protection-de-lenvironnement-icpe-france-metropolitaine-et-drom/',
    method: 'latitude/longitude publiées dans les CSV départementaux ; aucun point dérivé ; 3 242 lignes sans département ni coordonnée hors exports',
    color: 'rgba(245,168,120,.85)',
    read: readIcpe,
  });
})();
