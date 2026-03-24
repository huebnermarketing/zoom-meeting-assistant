export interface Settings {
  openaiApiKey: string
  companyName: string
  productDescription: string
  topObjections: string
  repName: string
  speakerMap: { rep: number; prospect: number }
  isFirstRun: boolean
}

export interface TranscriptLine {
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

export interface Suggestion {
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

export interface CaptureStatus {
  status: 'idle' | 'connecting' | 'active' | 'error' | 'stopped'
  message?: string
}

export type CopilotEvent =
  | { type: 'transcript'; data: TranscriptLine }
  | { type: 'suggestion'; data: Suggestion }
  | { type: 'status'; data: CaptureStatus }
