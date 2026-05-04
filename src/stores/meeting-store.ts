/**
 * MeetingStore — Zustand state management for the renderer process
 *
 * All state lives here: transcript, suggestions, audio levels, session status.
 * IPC events from the main process are wired in via React hooks (useTranscript, useSuggestions).
 */

import { create } from 'zustand';
import type { TranscriptEntry, Suggestion, VolumeLevel } from '../types';

interface MeetingState {
  // ── Session ──────────────────────────────────────────────────
  isRecording: boolean;
  meetingStartTime: number | null;

  // ── Transcript ───────────────────────────────────────────────
  transcript: TranscriptEntry[];
  interimEntry: TranscriptEntry | null;

  // ── AI Suggestions ───────────────────────────────────────────
  suggestions: Suggestion[];
  streamingText: Record<string, string>; // suggestionId → accumulated partial text

  // ── Audio ────────────────────────────────────────────────────
  clientVolume: number;

  // ── Actions ──────────────────────────────────────────────────
  startMeeting: () => void;
  stopMeeting: () => void;
  appendTranscript: (entry: TranscriptEntry) => void;
  setInterim: (entry: TranscriptEntry | null) => void;
  addSuggestion: (suggestion: Suggestion) => void;
  appendStreamingText: (id: string, delta: string) => void;
  clearStreamingText: (id: string) => void;
  finalizeSuggestion: (id: string) => void;
  dismissSuggestion: (id: string) => void;
  acceptSuggestion: (id: string) => void;
  restoreSuggestion: (id: string) => void;
  setVolume: (level: VolumeLevel) => void;
  reset: () => void;
}

const initialState = {
  isRecording: false,
  meetingStartTime: null as number | null,
  transcript: [] as TranscriptEntry[],
  interimEntry: null as TranscriptEntry | null,
  suggestions: [] as Suggestion[],
  streamingText: {} as Record<string, string>,
  clientVolume: 0,
};

export const useMeetingStore = create<MeetingState>((set) => ({
  ...initialState,

  startMeeting: () =>
    set({
      isRecording: true,
      meetingStartTime: Date.now(),
      transcript: [],
      suggestions: [],
      streamingText: {},
    }),

  stopMeeting: () =>
    set({ isRecording: false }),

  appendTranscript: (entry) =>
    set((s) => ({
      transcript: [...s.transcript, entry],
      interimEntry: null, // Clear interim when final arrives
    })),

  setInterim: (entry) =>
    set({ interimEntry: entry }),

  addSuggestion: (suggestion) =>
    set((s) => ({
      suggestions: [suggestion, ...s.suggestions], // Newest first
    })),

  appendStreamingText: (id, delta) =>
    set((s) => ({
      streamingText: {
        ...s.streamingText,
        [id]: (s.streamingText[id] || '') + delta,
      },
    })),

  clearStreamingText: (id) =>
    set((s) => {
      const { [id]: _, ...remaining } = s.streamingText;
      return { streamingText: remaining };
    }),

  finalizeSuggestion: (id) =>
    set((s) => {
      const streamedText = s.streamingText[id];
      const { [id]: _, ...remainingStreams } = s.streamingText;
      return {
        suggestions: s.suggestions.map((sg) =>
          sg.id === id ? { ...sg, text: streamedText || sg.text, isStreaming: false } : sg
        ),
        streamingText: remainingStreams,
      };
    }),

  dismissSuggestion: (id) =>
    set((s) => ({
      suggestions: s.suggestions.map((sg) =>
        sg.id === id ? { ...sg, status: 'dismissed' as const } : sg
      ),
    })),

  acceptSuggestion: (id) =>
    set((s) => ({
      suggestions: s.suggestions.map((sg) =>
        sg.id === id ? { ...sg, status: 'accepted' as const } : sg
      ),
    })),

  restoreSuggestion: (id) =>
    set((s) => ({
      suggestions: s.suggestions.map((sg) =>
        sg.id === id ? { ...sg, status: 'active' as const } : sg
      ),
    })),

  setVolume: (level) =>
    set({ clientVolume: level.client }),

  reset: () => set(initialState),
}));
