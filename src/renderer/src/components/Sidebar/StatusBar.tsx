import React, { useState, useEffect } from 'react'
import { useSession } from '../../hooks/useSession'
import { useCopilotStore } from '../../store/copilot.store'

export const StatusBar: React.FC = () => {
  const { startSession, stopSession, isCapturing, captureStatus } = useSession()
  const sessionStartedAt = useCopilotStore((s) => s.sessionStartedAt)
  const errorMessage = useCopilotStore((s) => s.errorMessage)
  const setShowSettings = useCopilotStore((s) => s.setShowSettings)
  const [elapsed, setElapsed] = useState('00:00')

  useEffect(() => {
    if (!sessionStartedAt || !isCapturing) {
      setElapsed('00:00')
      return
    }

    const interval = setInterval(() => {
      const diff = Math.floor((Date.now() - sessionStartedAt.getTime()) / 1000)
      const mins = Math.floor(diff / 60).toString().padStart(2, '0')
      const secs = (diff % 60).toString().padStart(2, '0')
      setElapsed(`${mins}:${secs}`)
    }, 1000)

    return () => clearInterval(interval)
  }, [sessionStartedAt, isCapturing])

  const statusColor = captureStatus === 'active' ? 'bg-green-500' :
    captureStatus === 'error' ? 'bg-red-500' :
    captureStatus === 'connecting' ? 'bg-yellow-500' : 'bg-gray-500'

  const statusText = captureStatus === 'active' ? 'LIVE' :
    captureStatus === 'connecting' ? 'CONNECTING' :
    captureStatus === 'error' ? 'ERROR' : 'READY'

  return (
    <div className="bg-slate-800 border-b border-slate-700 px-4 py-3">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <div className={`w-2.5 h-2.5 rounded-full ${statusColor} ${captureStatus === 'active' ? 'animate-pulse-green' : ''}`} />
          <span className="text-xs font-semibold tracking-wider text-slate-300">{statusText}</span>
          <span className="text-xs text-slate-500 font-mono">{elapsed}</span>
        </div>
        <button
          onClick={() => setShowSettings(true)}
          className="text-slate-400 hover:text-slate-200 transition-colors"
          title="Settings"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
          </svg>
        </button>
      </div>

      {errorMessage && (
        <p className="text-xs text-red-400 mb-2">{errorMessage}</p>
      )}

      <button
        onClick={isCapturing ? stopSession : startSession}
        className={`w-full py-2 px-4 rounded-lg text-sm font-semibold transition-all ${
          isCapturing
            ? 'bg-red-600 hover:bg-red-700 text-white'
            : 'bg-green-600 hover:bg-green-700 text-white'
        }`}
      >
        {isCapturing ? 'Stop Listening' : 'Start Listening'}
      </button>
    </div>
  )
}
