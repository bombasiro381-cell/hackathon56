/**
 * Drain3-inspired log/error template miner and rarity scorer.
 * Masks variable tokens (IDs, numbers, UUIDs, URLs, hex hashes) into `<*>`,
 * clusters messages whose non-masked tokens are IDENTICAL (equal token length),
 * and computes a rarity score in [0, 1] from cluster frequency.
 *
 * Design choice: matching is strict on purpose. Only tokens masked as variable
 * data (`<*>`) may differ, so two different error messages (e.g. a different
 * property in "reading 'x'") never merge into one noisy template. The failure
 * mode is therefore "wake the agent too often" rather than "silence a new bug".
 *
 * Rarity is 1.00 for the first occurrence of a template and 0.59 for the
 * second, so RARITY_THRESHOLD = 0.85 means "first occurrence only".
 */

export const RARITY_THRESHOLD = 0.85;

export function tokenizeAndMask(message: string): string[] {
  const normalized = message
    .replace(/https?:\/\/\S+/gi, "<*>")
    .replace(
      /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
      "<*>"
    )
    .replace(/\b0x[0-9a-f]+\b/gi, "<*>")
    .replace(/\b[0-9a-f]{12,}\b/gi, "<*>")
    // Quoted identifiers (e.g. reading 'discountCents') are meaningful: keep them.
    // Other quoted strings are usually user data: mask them.
    .replace(/'([^']*)'|"([^"]*)"/g, (m, a, b) =>
      /^[A-Za-z_$][\w$]*$/.test(a ?? b ?? "") ? m : "<*>"
    )
    // Any token containing a digit (ids, prefs_1637, 33, v2.1) is variable data.
    .replace(/\b\w*\d\w*(\.\d+)*\b/g, "<*>")
    .trim();

  if (!normalized) return ["<empty>"];
  return normalized.split(/\s+/);
}

export interface TemplateCluster {
  _id: string;
  tokens: string[];
  count: number;
}

export function matchCluster(
  tokens: string[],
  candidates: TemplateCluster[]
): { cluster: TemplateCluster; mergedTokens: string[] } | null {
  for (const candidate of candidates) {
    if (candidate.tokens.length !== tokens.length) continue;

    // Strict match: every position must be equal or a wildcard on either side.
    const same = tokens.every(
      (tok, i) =>
        candidate.tokens[i] === tok ||
        candidate.tokens[i] === "<*>" ||
        tok === "<*>"
    );
    if (!same) continue;

    const mergedTokens = candidate.tokens.map((tok, i) =>
      tok === tokens[i] ? tok : "<*>"
    );
    return { cluster: candidate, mergedTokens };
  }
  return null;
}

export function computeRarityScore(count: number): number {
  const safeCount = Math.max(1, count);
  const raw = 1 / (1 + Math.log1p(safeCount - 1));
  return Math.round(raw * 100) / 100;
}
