/**
 * useSuggestions — Bridges IPC suggestion events into the Zustand store
 *
 * Handles two event types:
 *   - suggestion:stream → incremental text deltas (typing effect)
 *   - suggestion:new    → completed suggestion with full text
 *
 * Flow: onStream accumulates text in streamingText map (rendered as a
 * "currently streaming" card). When onNew fires, we clear the streaming
 * entry and add the finalized suggestion to the suggestions array.
 */

import { useEffect } from 'react';
import { useMeetingStore } from '../stores/meeting-store';

export function useSuggestions(): void {
  const addSuggestion = useMeetingStore((s) => s.addSuggestion);
  const appendStreamingText = useMeetingStore((s) => s.appendStreamingText);
  const clearStreamingText = useMeetingStore((s) => s.clearStreamingText);

  useEffect(() => {
    if (!window.copilot?.suggestions) return;

    const unsubStream = window.copilot.suggestions.onStream((delta) => {
      appendStreamingText(delta.id, delta.text);
    });

    const unsubNew = window.copilot.suggestions.onNew((suggestion) => {
      // Remove from streaming map — it's now a finalized suggestion
      clearStreamingText(suggestion.id);
      // Add the completed suggestion (already has isStreaming: false + full text)
      addSuggestion(suggestion);
    });

    return () => {
      unsubStream();
      unsubNew();
    };
  }, [addSuggestion, appendStreamingText, clearStreamingText]);
}
