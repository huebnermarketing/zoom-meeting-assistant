/**
 * Per-speaker color assignment.
 *
 * Hashes a speaker name into a small palette of brand-aligned hues
 * so the same person always gets the same avatar color across a
 * call (Ishaan = always violet, second client = always teal, etc).
 *
 * The palette is restricted to hues that pair cleanly with the
 * dark surface and don't compete with the AI's green or your "self"
 * neutral. All values are OKLCH lightness 0.65 / chroma 0.18.
 */

const CLIENT_HUES = [
  280, // violet (default — used by Ishaan in demo)
  200, // teal-blue
  330, // pink
  30, // amber-warm
  160, // mint
];

/** Stable string hash → small int. */
function hash(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) {
    h = (h * 31 + name.charCodeAt(i)) >>> 0;
  }
  return h;
}

/** Returns an OKLCH color string for a given client speaker name. */
export function getClientAvatarColor(name: string): string {
  if (!name) return 'var(--accent-active)';
  const hue = CLIENT_HUES[hash(name) % CLIENT_HUES.length];
  return `oklch(0.62 0.18 ${hue})`;
}

/** Returns an OKLCH row tint (5% opacity) for the same hue. */
export function getClientRowTint(name: string): string {
  if (!name) return 'oklch(from var(--accent-active) l c h / 0.05)';
  const hue = CLIENT_HUES[hash(name) % CLIENT_HUES.length];
  return `oklch(0.62 0.18 ${hue} / 0.05)`;
}
