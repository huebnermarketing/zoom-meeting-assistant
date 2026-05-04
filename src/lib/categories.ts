/**
 * Suggestion category labels — single source of truth.
 *
 * Per DESIGN.md ("Don't"): "Add a new accent color to encode a category."
 * Categories are typographic only; color is reserved for state and focus.
 * The `label` is rendered inside the eyebrow row above each suggestion body.
 */
export const CATEGORY_LABELS: Record<string, string> = {
  question_response: 'Question',
  objection_handling: 'Objection',
  pricing_inquiry: 'Pricing',
  feature_question: 'Feature',
  closing_opportunity: 'Closing',
  general: 'General',
};

export function getCategoryLabel(category: string | undefined): string {
  if (!category) return CATEGORY_LABELS.general;
  return CATEGORY_LABELS[category] ?? CATEGORY_LABELS.general;
}

/**
 * Latency tier — encodes generation speed as a quality signal so
 * the rep gets instant comprehension instead of having to read a
 * raw "2.8s". Thresholds are chosen against PRODUCT.md's "under
 * 4s end-to-end" target.
 */
export type LatencyTier = 'fast' | 'ok' | 'slow';

export function getLatencyTier(generationMs: number | undefined): LatencyTier {
  if (!generationMs) return 'ok';
  if (generationMs < 2000) return 'fast';
  if (generationMs < 4000) return 'ok';
  return 'slow';
}

export const LATENCY_COLOR_VAR: Record<LatencyTier, string> = {
  fast: 'var(--state-go)',
  ok: 'var(--state-warn)',
  slow: 'var(--state-stop)',
};

/** Categories that benefit from an urgency cue when they arrive. */
export const URGENT_CATEGORIES = new Set<string>([
  'objection_handling',
  'closing_opportunity',
]);

export function isUrgentCategory(category: string | undefined): boolean {
  return !!category && URGENT_CATEGORIES.has(category);
}
