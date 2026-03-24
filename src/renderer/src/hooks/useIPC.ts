import { useEffect } from 'react'
import { useCopilotStore } from '../store/copilot.store'

declare global {
  interface Window {
    copilot: {
      startCapture: () => Promise<{ sessionId: string }>
      stopCapture: () => Promise<{ sessionId: string }>
      getSettings: () => Promise<{
        openaiApiKey: string
        companyName: string
        productDescription: string
        topObjections: string
        repName: string
        speakerMap: { rep: number; prospect: number }
        isFirstRun: boolean
      }>
      saveSettings: (partial: Record<string, unknown>) => Promise<{ success: boolean }>
      getSessionHistory: (limit: number) => Promise<unknown[]>
      onTranscript: (callback: (line: {
        id: string; sessionId: string; speaker: number; speakerLabel: 'rep' | 'prospect';
        text: string; isFinal: boolean; speechFinal: boolean; confidence: number; timestamp: Date
      }) => void) => () => void
      onSuggestion: (callback: (suggestion: {
        id: string; sessionId: string;
        type: 'objection' | 'question' | 'buying_signal' | 'small_talk' | 'general';
        urgency: 'high' | 'medium' | 'low'; headline: string; suggestion: string;
        bullets: string[]; followUp: string; triggeredBy: string; latencyMs: number; timestamp: Date
      }) => void) => () => void
      onCaptureStatus: (callback: (status: { status: string; message?: string }) => void) => () => void
      onSessionSaved: (callback: (data: { sessionId: string }) => void) => () => void
    }
  }
}

export function useIPC(): void {
  const addTranscript = useCopilotStore((s) => s.addTranscript)
  const addSuggestion = useCopilotStore((s) => s.addSuggestion)
  const setCaptureStatus = useCopilotStore((s) => s.setCaptureStatus)

  useEffect(() => {
    const cleanupTranscript = window.copilot.onTranscript((line) => {
      addTranscript(line)
    })

    const cleanupSuggestion = window.copilot.onSuggestion((suggestion) => {
      addSuggestion(suggestion)
    })

    const cleanupStatus = window.copilot.onCaptureStatus((status) => {
      const s = status.status as 'idle' | 'connecting' | 'active' | 'error' | 'stopped'
      setCaptureStatus(s, status.message)
    })

    return () => {
      cleanupTranscript()
      cleanupSuggestion()
      cleanupStatus()
    }
  }, [addTranscript, addSuggestion, setCaptureStatus])
}
