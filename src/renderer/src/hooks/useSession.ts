import { useCallback } from 'react'
import { useCopilotStore } from '../store/copilot.store'

interface UseSessionReturn {
  startSession: () => Promise<void>
  stopSession: () => Promise<void>
  isCapturing: boolean
  captureStatus: string
}

export function useSession(): UseSessionReturn {
  const isCapturing = useCopilotStore((s) => s.isCapturing)
  const captureStatus = useCopilotStore((s) => s.captureStatus)
  const setCapturing = useCopilotStore((s) => s.setCapturing)
  const setSessionId = useCopilotStore((s) => s.setSessionId)
  const setSessionStartedAt = useCopilotStore((s) => s.setSessionStartedAt)
  const setCaptureStatus = useCopilotStore((s) => s.setCaptureStatus)
  const clearSession = useCopilotStore((s) => s.clearSession)

  const startSession = useCallback(async () => {
    try {
      setCaptureStatus('connecting')
      setCapturing(true)
      const result = await window.copilot.startCapture()
      setSessionId(result.sessionId)
      setSessionStartedAt(new Date())
    } catch (err) {
      setCaptureStatus('error', String(err))
      setCapturing(false)
    }
  }, [setCaptureStatus, setCapturing, setSessionId, setSessionStartedAt])

  const stopSession = useCallback(async () => {
    try {
      await window.copilot.stopCapture()
      clearSession()
    } catch (err) {
      setCaptureStatus('error', String(err))
    }
  }, [clearSession, setCaptureStatus])

  return { startSession, stopSession, isCapturing, captureStatus }
}
