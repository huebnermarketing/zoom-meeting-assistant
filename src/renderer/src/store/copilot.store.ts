import { create } from 'zustand'

interface TranscriptLine {
  id: string
  sessionId: string
  speaker: number
  speakerLabel: 'rep' | 'prospect'
  text: string
  isFinal: boolean
  speechFinal: boolean
  confidence: number
  timestamp: Date
}

interface Suggestion {
  id: string
  sessionId: string
  type: 'objection' | 'question' | 'buying_signal' | 'small_talk' | 'general'
  urgency: 'high' | 'medium' | 'low'
  headline: string
  suggestion: string
  bullets: string[]
  followUp: string
  triggeredBy: string
  latencyMs: number
  timestamp: Date
}

interface CopilotState {
  sessionId: string | null
  isCapturing: boolean
  sessionStartedAt: Date | null
  captureStatus: 'idle' | 'connecting' | 'active' | 'error' | 'stopped'
  errorMessage: string | null
  suggestions: Suggestion[]
  transcripts: TranscriptLine[]
  interimText: string
  speakerMap: { rep: number; prospect: number }
  isFirstRun: boolean
  showSettings: boolean

  setCapturing: (v: boolean) => void
  setSessionId: (id: string | null) => void
  setSessionStartedAt: (d: Date | null) => void
  setCaptureStatus: (s: 'idle' | 'connecting' | 'active' | 'error' | 'stopped', msg?: string) => void
  addSuggestion: (s: Suggestion) => void
  addTranscript: (t: TranscriptLine) => void
  setInterimText: (text: string) => void
  setSpeakerMap: (map: { rep: number; prospect: number }) => void
  setIsFirstRun: (v: boolean) => void
  setShowSettings: (v: boolean) => void
  clearSession: () => void
}

export const useCopilotStore = create<CopilotState>((set) => ({
  sessionId: null,
  isCapturing: false,
  sessionStartedAt: null,
  captureStatus: 'idle',
  errorMessage: null,
  suggestions: [],
  transcripts: [],
  interimText: '',
  speakerMap: { rep: 0, prospect: 1 },
  isFirstRun: true,
  showSettings: false,

  setCapturing: (v) => set({ isCapturing: v }),
  setSessionId: (id) => set({ sessionId: id }),
  setSessionStartedAt: (d) => set({ sessionStartedAt: d }),
  setCaptureStatus: (s, msg) => set({ captureStatus: s, errorMessage: msg || null }),

  addSuggestion: (s) =>
    set((state) => ({
      suggestions: [s, ...state.suggestions].slice(0, 4)
    })),

  addTranscript: (t) =>
    set((state) => {
      if (!t.isFinal) {
        return { interimText: t.text }
      }
      return {
        transcripts: [...state.transcripts, t].slice(-30),
        interimText: ''
      }
    }),

  setInterimText: (text) => set({ interimText: text }),
  setSpeakerMap: (map) => set({ speakerMap: map }),
  setIsFirstRun: (v) => set({ isFirstRun: v }),
  setShowSettings: (v) => set({ showSettings: v }),

  clearSession: () =>
    set({
      sessionId: null,
      isCapturing: false,
      sessionStartedAt: null,
      captureStatus: 'idle',
      errorMessage: null,
      suggestions: [],
      transcripts: [],
      interimText: ''
    })
}))
