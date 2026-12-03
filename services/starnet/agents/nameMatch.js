/**
 * How two corporate names compare, and how a name becomes a matching key.
 *
 * Shared by the dossier and the connector agent: the agent needs the same
 * resemblance measure the dossier uses to decide that a record really is the
 * company it looked for, and neither module should own a copy.
 */

/** Name key: no accents, no legal suffix, no punctuation. */
export function nameKey(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(
      /\b(sasu|sas|sarl|eurl|sa|snc|sci|sca|scs|scop|selarl|selas|gie|eirl|ei|asa|as|ltd|limited|ltda|inc|corp|llc|gmbh|ag|nv|bv|oy|ab|as|spa|srl|s\.a\.)\b/g,
      ' ',
    )
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export const nameTokens = (value) =>
  new Set(nameKey(value).split(' ').filter(Boolean));

/** 0–100 name resemblance between two corporate names. */
export function nameScore(left, right) {
  const a = nameKey(left);
  const b = nameKey(right);
  if (!a || !b) return 0;
  if (a === b) return 100;
  if (a.includes(b) || b.includes(a)) {
    const shorter = a.length <= b.length ? a : b;
    const longer = a.length <= b.length ? b : a;
    // "MARIO" is inside "MARIO SURF SCHOOL" without being the company: an
    // inclusion only counts when the shorter name is a real name (two words or
    // most of the longer string), never a single generic token.
    const words = shorter.split(' ').filter(Boolean).length;
    if (words >= 2 || shorter.length >= longer.length * 0.7) return 82;
  }
  const first = nameTokens(left);
  const second = nameTokens(right);
  const shared = [...first].filter((token) => second.has(token)).length;
  if (!shared) return 0;
  const union = new Set([...first, ...second]).size;
  return Math.round((shared / union) * 78);
}
