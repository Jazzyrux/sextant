/**
 * Lecture cartographique du PIB consolidé.
 *
 * Un point porte toujours sa mesure, son année, son unité et sa source. La
 * taille suit `valueUsd` quand un taux de change officiel a permis de convertir
 * la publication locale ; sinon le point garde une taille neutre. Une valeur
 * absente n'est jamais dessinée comme zéro.
 */

export const GDP_LAYER_ID = 'gdp';

export const GDP_LEVEL_COLORS = Object.freeze({
  country: '#ffd166',
  province: '#7fe3ff',
  city: '#57e0a0',
  unknown: '#9ca6b0',
});

export const GDP_MEASURE_LABELS = Object.freeze({
  gdp_market: 'PIB, prix courants',
  gdp_basic_prices: 'PIB aux prix de base',
  grp_expenditure: 'PIB régional, méthode des dépenses',
});

function finite(value) {
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

export function gdpValue(point) {
  return finite(point?.valueUsd) ?? finite(point?.value);
}

export function gdpColor(point) {
  return GDP_LEVEL_COLORS[point?.level] || GDP_LEVEL_COLORS.unknown;
}

export function gdpSize(point) {
  const value = gdpValue(point);
  if (value === null || value <= 0) return 5;
  return Math.max(5, Math.min(28, Math.round(4 + Math.log10(value + 1) * 2)));
}

export function gdpMeasureLabel(point) {
  return GDP_MEASURE_LABELS[point?.measure] || point?.priceBasis || 'PIB';
}

function compactValue(value, unit) {
  if (!Number.isFinite(value)) return '—';
  const absolute = Math.abs(value);
  const formatted =
    absolute >= 1e12
      ? `${(value / 1e12).toLocaleString('fr-FR', {
          maximumFractionDigits: 2,
        })} T`
      : absolute >= 1e9
        ? `${(value / 1e9).toLocaleString('fr-FR', {
            maximumFractionDigits: 1,
          })} Md`
        : absolute >= 1e6
          ? `${(value / 1e6).toLocaleString('fr-FR', {
              maximumFractionDigits: 1,
            })} M`
          : value.toLocaleString('fr-FR', { maximumFractionDigits: 0 });
  return `${formatted} ${unit}`;
}

/** Une étiquette nomme la valeur convertie et, sinon, la valeur publiée. */
export function gdpLabel(point) {
  const name = point?.name || point?.label || 'Sans nom';
  const converted = finite(point?.valueUsd);
  const local = finite(point?.value);
  const year = Number.isFinite(point?.year) ? ` (${point.year})` : '';
  if (converted !== null)
    return `${name} · ${compactValue(converted, 'USD')}${year}`;
  if (local !== null)
    return `${name} · ${compactValue(local, point?.currency || '')}${year}`;
  return name;
}

/**
 * Une maille agrégée : son nom, sa valeur et son année. La valeur est celle de
 * la série retenue par l'échelle (`resolutionLadder.aggregateAtLevel`), jamais
 * une somme de fournisseurs différents.
 */
export function gdpGroupLabel(group) {
  const name = group?.label || group?.name || group?.key || 'Sans nom';
  const value = finite(group?.value);
  if (value === null) return name;
  const year = Number.isFinite(group?.year) ? ` (${group.year})` : '';
  const unit = group?.unit === 'USD' ? 'USD' : group?.unit || '';
  return `${name} · ${compactValue(value, unit)}${year}`;
}

export function gdpLevels(points = []) {
  const levels = {};
  for (const point of points) {
    const level = point?.level || 'unknown';
    levels[level] = (levels[level] || 0) + 1;
  }
  return levels;
}

export function gdpSources(points = []) {
  const sources = {};
  for (const point of points) {
    const source = point?.source || 'inconnue';
    sources[source] = (sources[source] || 0) + 1;
  }
  return sources;
}
