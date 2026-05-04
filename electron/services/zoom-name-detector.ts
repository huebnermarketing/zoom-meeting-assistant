/**
 * ZoomNameDetector — Identifies the local user from their Zoom display name
 *
 * Uses ONLY the name configured in App Settings (zoomDisplayName).
 * No auto-detection, no guessing — the user sets their name once in Settings
 * and that's the single source of truth.
 *
 * If no name is set → everything is labeled as "other" with the actual
 * speaker name from Zoom captions (no "Me" guessing).
 */

let cachedLocalName: string | null = null;

/**
 * Set the local user's Zoom display name from App Settings.
 * Call once at transcription start.
 *
 * @param settingsName - Value from AppSettings.zoomDisplayName
 */
export function setLocalZoomName(settingsName?: string | null): void {
  if (settingsName && settingsName.trim().length > 0) {
    cachedLocalName = settingsName.trim();
    console.log(`[ZoomName] Local user name from settings: "${cachedLocalName}"`);
  } else {
    cachedLocalName = null;
    console.log('[ZoomName] No name set in Settings — all speakers will show their Zoom names');
  }
}

/**
 * Normalize a name for comparison: lowercase, collapse whitespace, trim.
 */
function normalize(name: string): string {
  return name.toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Check whether a speaker name from Zoom captions matches the local user.
 *
 * Only returns true if the user has set their name in Settings AND
 * the caption speaker name matches it.
 *
 * Handles:
 *   - Case differences ("vishal vasiya" vs "Vishal Vasiya")
 *   - Partial matches ("Vishal" matches "Vishal Vasiya")
 *   - Zoom annotations like "(Host)", "(Me)", "(Host, Me)" — stripped before comparison
 *   - Extra whitespace
 */
export function isLocalSpeaker(speakerName: string): boolean {
  // No name configured in settings → can't identify anyone as "me"
  if (!cachedLocalName) return false;

  // Strip Zoom annotations like "(Host)", "(Me)", "(Host, Me)"
  const cleaned = speakerName.replace(/\s*\(.*?\)\s*/g, '').trim();
  const normalSpeaker = normalize(cleaned);
  const normalLocal = normalize(cachedLocalName);

  if (!normalSpeaker || !normalLocal) return false;

  // Exact match
  if (normalSpeaker === normalLocal) return true;

  // Partial: "Vishal" matches "Vishal Vasiya", or vice versa
  if (normalLocal.startsWith(normalSpeaker) || normalSpeaker.startsWith(normalLocal)) return true;

  return false;
}

/**
 * Get the cached local name (after setLocalZoomName has been called).
 * Returns null if not configured.
 */
export function getLocalName(): string | null {
  return cachedLocalName;
}
