/**
 * The house models' inference, with no filesystem and no runtime dependency.
 *
 * Both artifacts (`sector-model.json`, `specialists.json`) are plain JSON and
 * both scorers are multinomial Naive Bayes over company-name tokens, so the
 * arithmetic that turns a name into a sector — or into a vertical probability —
 * belongs in one module that a browser bundle, a Node process and a Cloudflare
 * Worker can all import. `sectorModel.js` and `specialists.js` keep owning the
 * artifact loading (they read a file or honour a path override); this module
 * only does the maths.
 *
 * Changing `tokenizeCompanyName` invalidates both artifacts, so it stays here,
 * exactly where the training scripts read it from.
 */

/** The same tokenizer trains and infers. Words of 3+ letters, plus bigrams. */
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

/** A detector is offered for sale only above this measured F1. */
export const SPECIALIST_PRODUCTION_F1 = 0.35;

/**
 * Classify a name against the general sector model, or null when the artifact
 * is missing or the name carries no token.
 */
export function classifySectorName(model, name) {
  if (
    !model ||
    !Array.isArray(model.vocabulary) ||
    !Array.isArray(model.labels)
  )
    return null;
  const tokens = tokenizeCompanyName(name);
  if (!tokens.length) return null;
  const index = new Map(model.vocabulary.map((token, at) => [token, at]));
  const scores = model.labels.map((label, classIndex) => {
    let score = model.logPrior?.[classIndex] || 0;
    for (const token of tokens) {
      const at = index.get(token);
      if (at === undefined) continue;
      score += model.logLikelihood?.[classIndex]?.[at] || 0;
    }
    return { label, score };
  });
  scores.sort((left, right) => right.score - left.score);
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

/** What the sector artifact says about itself, for an API or a panel. */
export function sectorSummary(model) {
  if (!model) return { available: false };
  return {
    available: true,
    version: model.version,
    trainedAt: model.trainedAt,
    source: model.source,
    licence: model.licence,
    rows: model.rows,
    vocabulary: model.vocabulary?.length || 0,
    classes: model.labels?.length || 0,
    metrics: model.metrics || null,
    tokenizer: model.tokenizer || null,
    notes: model.notes || null,
  };
}

/**
 * Probability that `name` belongs to one vertical. The background is the whole
 * register, so a token that is common everywhere (HOLDING, AS) contributes
 * nothing; a token specific to the vertical raises the score.
 */
export function probabilityForVertical(model, name, vertical) {
  if (!model || !vertical?.tokenCounts) return null;
  const tokens = tokenizeCompanyName(name);
  if (!tokens.length) return null;
  const vocab = new Map(
    (model.vocabulary || []).map(([token, count]) => [token, count]),
  );
  const vocabSize = Math.max(1, model.vocabulary?.length || 1);
  const alpha = Number(model.alpha) || 0.5;
  const background = model.background || {};
  const prior = Math.log(
    (vertical.docs + 1) / Math.max(1, background.docs - vertical.docs + 1),
  );
  let score = prior;
  for (const token of tokens) {
    const positive = vertical.tokenCounts[token] || 0;
    const global = vocab.get(token) || 0;
    if (!positive && !global) continue;
    const p = (positive + alpha) / (vertical.tokens + alpha * vocabSize);
    const q = (global + alpha) / (background.tokens + alpha * vocabSize);
    score += Math.log(p / q);
  }
  const bounded = Math.max(-40, Math.min(40, score));
  return 1 / (1 + Math.exp(-bounded));
}

/** Classify a name against every trained specialist, strongest first. */
export function classifySpecialistModel(model, name) {
  if (!model?.verticals) return [];
  return Object.values(model.verticals)
    .map((vertical) => {
      const probability = probabilityForVertical(model, name, vertical);
      return {
        id: vertical.id,
        label: vertical.label,
        probability: Number((probability || 0).toFixed(4)),
        status:
          Number(vertical.metrics?.f1) >= SPECIALIST_PRODUCTION_F1
            ? 'production'
            : 'lab',
        metrics: vertical.metrics,
      };
    })
    .filter((entry) => entry.probability > 0)
    .sort((left, right) => right.probability - left.probability);
}

/** What the specialist artifact says about itself, with its measured metrics. */
export function specialistsSummary(model) {
  if (!model) return { available: false };
  const verticals = Object.values(model.verticals || {});
  return {
    available: true,
    version: model.version,
    trainedAt: model.trainedAt,
    source: model.source,
    licence: model.licence,
    backgroundDocs: model.background?.docs || 0,
    backgroundTokens: model.background?.tokens || 0,
    vocabulary: model.vocabulary?.length || 0,
    verticals: verticals.length,
    production: verticals.filter(
      (vertical) => Number(vertical.metrics?.f1) >= SPECIALIST_PRODUCTION_F1,
    ).length,
    metrics: Object.fromEntries(
      verticals.map((vertical) => [vertical.id, vertical.metrics]),
    ),
  };
}
