/**
 * Le lecteur CSV des sources françaises.
 *
 * BAN et DVF publient du CSV (parfois compressé). Le lecteur ne devine rien :
 * il lit l'en-tête, associe chaque colonne par son nom, et rend une liste
 * d'objets. Un champ vide reste `''`, jamais `null` ni zéro.
 */

/** Découpe une ligne CSV en respectant les guillemets doublés. */
export function splitCsvLine(line, delimiter = null) {
  const cells = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quoted) {
      if (char === '"') {
        if (line[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else quoted = false;
      } else cell += char;
    } else if (char === '"') quoted = true;
    else if (delimiter ? char === delimiter : char === ',' || char === ';') {
      cells.push(cell);
      cell = '';
    } else cell += char;
  }
  cells.push(cell);
  return cells;
}

/**
 * Lit un CSV complet : la première ligne donne les colonnes, les suivantes les
 * valeurs. Une ligne vide est ignorée, une ligne courte laisse les colonnes
 * manquantes à `''`.
 */
export function parseCsv(text, { delimiter = null } = {}) {
  const rows = [];
  let header = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const cells = splitCsvLine(raw, delimiter);
    if (!header) {
      header = cells.map((cell) => cell.trim());
      continue;
    }
    const row = {};
    for (let index = 0; index < header.length; index += 1) {
      row[header[index]] = (cells[index] ?? '').trim();
    }
    rows.push(row);
  }
  return { header: header || [], rows };
}
