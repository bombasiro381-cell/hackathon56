/**
 * Drain3-inspired log/error template miner and rarity scorer.
 * Masks variable tokens (IDs, numbers, UUIDs, URLs, hex hashes) into `<*>`,
 * clusters messages of equal token length above a similarity threshold,
 * and computes a rarity score in [0, 1] from cluster frequency.
 */

export const RARITY_THRESHOLD = 0.45;
const SIMILARITY_THRESHOLD = 0.5;

export function tokenizeAndMask(message: string): string[] {
  const normalized = message
    .replace(/https?:\/\/\S+/gi, "<*>")
    .replace(
      /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
      "<*>"
    )
    .replace(/\b0x[0-9a-f]+\b/gi, "<*>")
    .replace(/\b[0-9a-f]{12,}\b/gi, "<*>")
    .replace(/'[^']*'|"[^"]*"/g, "<*>")
    .replace(/\b\d+(\.\d+)?\b/g, "<*>")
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
  let bestCluster: TemplateCluster | null = null;
  let bestScore = -1;

  for (const candidate of candidates) {
    if (candidate.tokens.length !== tokens.length) continue;

    let matches = 0;
    for (let i = 0; i < tokens.length; i++) {
      if (candidate.tokens[i] === tokens[i] || candidate.tokens[i] === "<*>") {
        matches++;
      }
    }

    const similarity = matches / tokens.length;
    if (similarity >= SIMILARITY_THRESHOLD && similarity > bestScore) {
      bestScore = similarity;
      bestCluster = candidate;
    }
  }

  if (!bestCluster) return null;

  const mergedTokens = bestCluster.tokens.map((tok, i) =>
    tok === tokens[i] ? tok : "<*>"
  );

  return { cluster: bestCluster, mergedTokens };
}

export function computeRarityScore(count: number): number {
  const safeCount = Math.max(1, count);
  const raw = 1 / (1 + Math.log1p(safeCount - 1));
  return Math.round(raw * 100) / 100;
}
