import { contextBridge, ipcRenderer } from 'electron'
import type { Settings, TranscriptLine, Suggestion, CaptureStatus } from '../types'

const api = {
  startCapture: (): Promise<{ sessionId: string }> =>
    ipcRenderer.invoke('capture:start'),

  stopCapture: (): Promise<{ sessionId: string }> =>
    ipcRenderer.invoke('capture:stop'),

  getSettings: (): Promise<Settings> =>
    ipcRenderer.invoke('settings:get'),

  saveSettings: (partial: Partial<Settings>): Promise<{ success: boolean }> =>
    ipcRenderer.invoke('settings:save', partial),

  getSessionHistory: (limit: number): Promise<unknown[]> =>
    ipcRenderer.invoke('session:history', { limit }),

  onTranscript: (callback: (line: TranscriptLine) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, line: TranscriptLine): void => {
      callback(line)
    }
    ipcRenderer.on('transcript:new', handler)
    return () => ipcRenderer.removeListener('transcript:new', handler)
  },

  onSuggestion: (callback: (suggestion: Suggestion) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, suggestion: Suggestion): void => {
      callback(suggestion)
    }
    ipcRenderer.on('suggestion:new', handler)
    return () => ipcRenderer.removeListener('suggestion:new', handler)
  },

  onCaptureStatus: (callback: (status: CaptureStatus) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, status: CaptureStatus): void => {
      callback(status)
    }
    ipcRenderer.on('capture:status', handler)
    return () => ipcRenderer.removeListener('capture:status', handler)
  },

  onSessionSaved: (callback: (data: { sessionId: string }) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: { sessionId: string }): void => {
      callback(data)
    }
    ipcRenderer.on('session:saved', handler)
    return () => ipcRenderer.removeListener('session:saved', handler)
  }
}

contextBridge.exposeInMainWorld('copilot', api)

export type CopilotAPI = typeof api
