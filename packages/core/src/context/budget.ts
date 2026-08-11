/**
 * Token budgeting for context assembly. As memory and history grow, blindly
 * injecting everything eventually overflows the model's context window (or wastes
 * it). These helpers keep the highest-priority items and drop the rest, so the
 * context stays within budget without a hard item cap that ignores size.
 */

/** Cheap, model-agnostic token estimate (~4 chars/token for English). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/**
 * Keep items from the front (assumed most important first) until the token budget
 * is exhausted. A single oversized item still counts and stops the fill. Returns
 * the kept items in their original order.
 */
export function fitToBudget<T>(items: T[], maxTokens: number, textOf: (item: T) => string): T[] {
  if (maxTokens <= 0) return [];
  const kept: T[] = [];
  let used = 0;
  for (const item of items) {
    const cost = estimateTokens(textOf(item));
    if (used + cost > maxTokens) break;
    kept.push(item);
    used += cost;
  }
  return kept;
}
