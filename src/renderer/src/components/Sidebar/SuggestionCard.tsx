import React, { useState, useEffect } from 'react'

interface Suggestion {
  id: string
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

interface SuggestionCardProps {
  suggestion: Suggestion
}

const urgencyColors: Record<string, string> = {
  high: 'border-l-red-500 bg-red-500/5',
  medium: 'border-l-amber-500 bg-amber-500/5',
  low: 'border-l-indigo-500 bg-indigo-500/5'
}

const urgencyBadgeColors: Record<string, string> = {
  high: 'bg-red-500/20 text-red-400',
  medium: 'bg-amber-500/20 text-amber-400',
  low: 'bg-indigo-500/20 text-indigo-400'
}

const typeBadgeColors: Record<string, string> = {
  objection: 'bg-red-500/20 text-red-300',
  question: 'bg-blue-500/20 text-blue-300',
  buying_signal: 'bg-green-500/20 text-green-300',
  small_talk: 'bg-purple-500/20 text-purple-300',
  general: 'bg-slate-500/20 text-slate-300'
}

export const SuggestionCard: React.FC<SuggestionCardProps> = ({ suggestion }) => {
  const [copied, setCopied] = useState(false)
  const [faded, setFaded] = useState(false)

  useEffect(() => {
    const timer = setTimeout(() => setFaded(true), 60000)
    return () => clearTimeout(timer)
  }, [])

  const handleCopy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(suggestion.suggestion)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // clipboard may not be available
    }
  }

  return (
    <div
      onClick={handleCopy}
      className={`animate-slide-in border-l-4 rounded-r-lg p-3 mb-2 cursor-pointer transition-all hover:scale-[1.01] ${
        urgencyColors[suggestion.urgency]
      } ${faded ? 'suggestion-faded' : ''}`}
    >
      <div className="flex items-center gap-2 mb-1.5">
        <span className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${urgencyBadgeColors[suggestion.urgency]}`}>
          {suggestion.urgency}
        </span>
        <span className={`text-[10px] font-medium uppercase px-1.5 py-0.5 rounded ${typeBadgeColors[suggestion.type]}`}>
          {suggestion.type.replace('_', ' ')}
        </span>
        {copied && (
          <span className="text-[10px] text-green-400 ml-auto">Copied!</span>
        )}
        <span className="text-[10px] text-slate-500 ml-auto">{suggestion.latencyMs}ms</span>
      </div>

      {/* What they asked / said */}
      <div className="mb-2 bg-slate-800/50 rounded px-2 py-1.5">
        <p className="text-[10px] uppercase tracking-wider text-slate-500 mb-0.5">They asked</p>
        <p className="text-xs text-slate-300 italic">&ldquo;{suggestion.headline}&rdquo;</p>
      </div>

      {/* What to say */}
      <div className="mb-2 bg-emerald-500/10 border border-emerald-500/20 rounded px-2 py-1.5">
        <p className="text-[10px] uppercase tracking-wider text-emerald-400 mb-0.5">Say this</p>
        <p className="text-sm text-slate-100 font-medium">{suggestion.suggestion}</p>
      </div>

      {suggestion.bullets.length > 0 && (
        <ul className="mb-2 space-y-0.5">
          {suggestion.bullets.map((bullet, i) => (
            <li key={i} className="text-xs text-slate-300 flex items-start gap-1.5">
              <span className="text-emerald-500 mt-0.5">&#x2713;</span>
              {bullet}
            </li>
          ))}
        </ul>
      )}

      <p className="text-xs text-slate-500">
        Next: {suggestion.followUp}
      </p>
    </div>
  )
}
