/* ATLAS — vague 2, famille 2 : aires de covoiturage.
 *
 * data.gouv.fr, « Aires de covoiturage en France » (5bcf4595634f412cc744840c),
 * fichier XLSX national consolidé par BlaBlaCar, millésime 2018 : 2 191
 * lignes de données, toutes lues et toutes géolocalisées. Le classeur est
 * décompressé dans le navigateur (ZIP + XML), sans bibliothèque externe.
 */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  if (!v2) return;
  const { readXlsxRows } = v2.helpers;

  const COVOIT_URL =
    'https://static.data.gouv.fr/resources/aires-de-covoiturage-en-france/20181024-154858/fichier-national-aires-covoiturage-2018-consolide-par-blablacar.xlsx';

  function numberFrom(value) {
    const num = Number(String(value ?? '').replace(',', '.'));
    return Number.isFinite(num) ? num : null;
  }

  async function readCovoiturage() {
    const rows = await readXlsxRows(COVOIT_URL);
    const head = rows[0] || [];
    const col = (name) => head.findIndex((label) => String(label || '').trim().toLowerCase() === name.toLowerCase());
    const iName = col('Nom du lieu');
    const iAddress = col('Adresse');
    const iPostal = col('Code postal');
    const iCity = col('Ville');
    const iLat = col('Latitude');
    const iLon = col('Longitude');
    const iType = col('Type de parking');
    const iSource = col('Source');
    const iPlaces = col('Places');
    const iPmr = col('PMR');
    const iPublic = col('Transport public');
    const iPrice = col('Prix');
    const iOpening = col('Ouverture');
    const iOwner = col('Proprietaire');
    const iLight = col('Lumière');
    const iBike = col('Velo');
    const records = [];
    let total = 0;
    let unplaced = 0;
    for (let r = 1; r < rows.length; r += 1) {
      const row = rows[r] || [];
      const hasData = row.some((cell) => String(cell ?? '').trim() !== '');
      if (!hasData) continue;
      total += 1;
      const lat = numberFrom(row[iLat]);
      const lon = numberFrom(row[iLon]);
      if (lat == null || lon == null || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
        unplaced += 1;
        continue;
      }
      const name = String(row[iName] || '').trim() || 'Aire de covoiturage';
      const city = String(row[iCity] || '').trim();
      const postal = String(row[iPostal] || '').trim();
      const type = String(row[iType] || '').trim();
      const places = String(row[iPlaces] || '').trim();
      const operator = String(row[iSource] || '').trim();
      records.push({
        lat,
        lon,
        count: 1,
        label: `${name}${city ? ` · ${city}` : ''}${postal ? ` (${postal})` : ''}${type ? ` · ${type}` : ''}${places ? ` · ${places} places` : ''}${operator ? ` · ${operator}` : ''}`,
        nom: name,
        adresse: String(row[iAddress] || '').trim(),
        codePostal: postal,
        ville: city,
        type,
        source: operator,
        places: Number(places) || null,
        pmr: String(row[iPmr] || '').trim(),
        transportPublic: String(row[iPublic] || '').trim(),
        prix: String(row[iPrice] || '').trim(),
        ouverture: String(row[iOpening] || '').trim(),
        proprietaire: String(row[iOwner] || '').trim(),
        lumiere: String(row[iLight] || '').trim(),
        velo: String(row[iBike] || '').trim(),
      });
    }
    return {
      kind: 'points',
      records,
      count: records.length,
      derived: {
        method: 'latitude et longitude publiées par la source (colonnes Latitude et Longitude du fichier XLSX)',
        placed: records.length,
        total,
        note: `${total} aires et parkings lus · ${records.length} géolocalisés${unplaced ? ` · ${unplaced} sans coordonnée valide` : ''} · millésime 2018`,
      },
    };
  }

  v2.register({
    id: 'ouv-fr-covoiturage',
    label: 'Aires de covoiturage et parkings · data.gouv.fr (BlaBlaCar 2018)',
    unit: 'aires',
    source:
      'data.gouv.fr, « Aires de covoiturage en France » (5bcf4595634f412cc744840c), fichier national consolidé par BlaBlaCar, XLSX 274 711 octets, millésime 2018 lu en entier',
    license: 'Licence Ouverte / Open Licence (fr-lo) — BlaBlaCar / data.gouv.fr',
    count: 2191,
    bytes: 274711,
    readAt: '2026-12-15T00:00:00Z',
    sourceUrl: 'https://www.data.gouv.fr/fr/datasets/aires-de-covoiturage-en-france/',
    method: 'latitude et longitude publiées (colonnes Latitude/Longitude), aucun point dérivé',
    color: 'rgba(122,194,245,.85)',
    read: readCovoiturage,
  });
})();
