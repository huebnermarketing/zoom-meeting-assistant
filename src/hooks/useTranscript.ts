/**
 * useTranscript — Bridges IPC transcript events into the Zustand store
 *
 * Call once at the top level of the app. Subscribes to:
 *   - transcript:update  → final transcript entries
 *   - transcript:interim → partial (still speaking) entries
 */

import { useEffect } from 'react';
import { useMeetingStore } from '../stores/meeting-store';

export function useTranscript(): void {
  const appendTranscript = useMeetingStore((s) => s.appendTranscript);
  const setInterim = useMeetingStore((s) => s.setInterim);

  useEffect(() => {
    if (!window.copilot?.transcript) return;

    const unsubFinal = window.copilot.transcript.onUpdate((entry) => {
      appendTranscript(entry);
    });

    const unsubInterim = window.copilot.transcript.onInterim((entry) => {
      setInterim(entry);
    });

    return () => {
      unsubFinal();
      unsubInterim();
    };
  }, [appendTranscript, setInterim]);
}
