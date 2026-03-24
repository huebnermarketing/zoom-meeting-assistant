import React, { useRef, useEffect } from 'react'
import { useCopilotStore } from '../../store/copilot.store'

export const TranscriptFeed: React.FC = () => {
  const transcripts = useCopilotStore((s) => s.transcripts)
  const interimText = useCopilotStore((s) => s.interimText)
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [transcripts, interimText])

  return (
    <div className="flex-1 overflow-y-auto px-3 py-2 space-y-1.5">
      {transcripts.length === 0 && !interimText && (
        <div className="flex items-center justify-center py-8 text-slate-500 text-xs">
          Transcript will appear here when speaking starts
        </div>
      )}

      {transcripts.map((t) => (
        <div
          key={t.id}
          className={`text-xs group ${
            t.speakerLabel === 'prospect' ? 'ml-2' : ''
          }`}
          title={new Date(t.timestamp).toLocaleTimeString()}
        >
          <span
            className={`font-semibold ${
              t.speakerLabel === 'prospect' ? 'text-indigo-400' : 'text-slate-500'
            }`}
          >
            {t.speakerLabel === 'prospect' ? 'Prospect' : 'You'}:
          </span>{' '}
          <span className={t.speakerLabel === 'prospect' ? 'text-slate-200' : 'text-slate-400'}>
            {t.text}
          </span>
        </div>
      ))}

      {interimText && (
        <div className="text-xs ml-2 opacity-40">
          <span className="font-semibold text-indigo-400">...</span> {interimText}
        </div>
      )}

      <div ref={bottomRef} />
    </div>
  )
}
