/**
 * A trained sector classifier, used only when the rules do not know.
 *
 * The model is a multinomial Naive Bayes over company-name tokens, trained on
 * the Norwegian Enhetsregisteret dump (name → NACE code → sector). It is a
 * *fallback*, not a replacement for the curated vocabulary in `sectors.js`:
 * rules stay first, the model fills the `other` bucket, and every prediction
 * carries its confidence and its model version.
 *
 * The artifact is plain JSON, so inference needs no Python, GPU or service. It
 * is produced by `scripts/train-sector-model.mjs`; see `training/README.md`.
 */

import { existsSync, readFileSync } from 'node:fs';

const MODEL_URL = new URL('./models/sector-model.json', import.meta.url);
const NACE_SECTORS = Object.freeze([
  [/^(01|02|03)/, 'agriculture'],
  [/^(05|06|07|08|09)/, 'industry'],
  [/^(10|11|12)/, 'food'],
  [/^(13|14|15|16|17|18)/, 'industry'],
  [/^(19|20|22|23|24|25|26|27|28|29|30|31|32|33)/, 'industry'],
  [/^21/, 'health'],
  [/^(35|36|37|38|39)/, 'energy'],
  [/^(41|42|43)/, 'construction'],
  [/^45/, 'automotive'],
  [/^46/, 'wholesale'],
  [/^47/, 'retail'],
  [/^(49|50|51|52|53)/, 'logistics'],
  [/^(55|56)/, 'hospitality'],
  [/^(58|59|60)/, 'media'],
  [/^(61|62|63)/, 'tech'],
  [/^(64|65|66)/, 'finance'],
  [/^68/, 'realestate'],
  [/^(69|70|71|72|73|74|75|77|78|79|80|81|82)/, 'services'],
  [/^84/, 'public'],
  [/^85/, 'education'],
  [/^(86|87|88)/, 'health'],
  [/^(90|91|92|93)/, 'culture'],
  [/^(94|95|96)/, 'services'],
]);

/** Map a NACE rev.2 code (e.g. "43.210") to the app's sector vocabulary. */
export function sectorForNace(code) {
  const digits = String(code || '').replace(/[^0-9]/g, '');
  if (!digits) return 'other';
  for (const [pattern, sector] of NACE_SECTORS)
    if (pattern.test(digits)) return sector;
  return 'other';
}

/** The same tokenizer trains and infers; changing it invalidates the artifact. */
export function tokenizeCompanyName(name) {
  const text = String(name || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  if (!text) return [];
  const words = text.split(/\s+/).filter((word) => word.length >= 3);
  const tokens = [...words];
  for (let index = 0; index + 1 < words.length; index += 1)
    tokens.push(`${words[index]}_${words[index + 1]}`);
  return tokens;
}

let cached = null;

/** Read the artifact once; a missing model is a normal state, not an error. */
export function loadSectorModel(
  path = process.env.GEV_SECTOR_MODEL || MODEL_URL,
) {
  if (cached) return cached;
  const file = path instanceof URL ? path : new URL(`file://${path}`);
  if (!existsSync(file)) return null;
  try {
    cached = JSON.parse(readFileSync(file, 'utf8'));
    return cached;
  } catch {
    return null;
  }
}

/** Classify a name, or return null when no model has been trained. */
export function classifyCompanyName(name, { model = loadSectorModel() } = {}) {
  if (!model || !Array.isArray(model.vocabulary)) return null;
  const tokens = tokenizeCompanyName(name);
  if (!tokens.length) return null;
  const index = new Map(model.vocabulary.map((token, at) => [token, at]));
  const scores = model.labels.map((label, classIndex) => {
    let score = model.logPrior[classIndex] || 0;
    for (const token of tokens) {
      const at = index.get(token);
      if (at === undefined) continue;
      score += model.logLikelihood[classIndex][at] || 0;
    }
    return { label, score };
  });
  scores.sort((a, b) => b.score - a.score);
  const best = scores[0];
  const max = best.score;
  const total = scores.reduce(
    (sum, entry) => sum + Math.exp(entry.score - max),
    0,
  );
  const confidence = total > 0 ? 1 / total : 0;
  const second = scores[1] || null;
  return {
    sector: best.label,
    confidence: Number(confidence.toFixed(4)),
    margin: second ? Number((best.score - second.score).toFixed(4)) : null,
    second: second?.label || null,
    tokens: tokens.length,
    modelVersion: model.version || null,
  };
}

/** Metrics and provenance for the API, never a promise of accuracy. */
export function sectorModelInfo(model = loadSectorModel()) {
  if (!model) return { available: false };
  return {
    available: true,
    version: model.version,
    trainedAt: model.trainedAt,
    source: model.source,
    licence: model.licence,
    rows: model.rows,
    vocabulary: model.vocabulary.length,
    classes: model.labels.length,
    metrics: model.metrics,
    tokenizer: model.tokenizer,
    notes: model.notes,
  };
}

/** Test seam: forget the cached artifact after a retrain in the same process. */
export function resetSectorModelCache() {
  cached = null;
}
