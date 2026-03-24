import React from 'react'
import { useCopilotStore } from '../../store/copilot.store'
import { SuggestionCard } from './SuggestionCard'

export const SuggestionList: React.FC = () => {
  const suggestions = useCopilotStore((s) => s.suggestions)

  if (suggestions.length === 0) {
    return (
      <div className="flex items-center justify-center py-8 text-slate-500 text-xs">
        AI suggestions will appear here during the call
      </div>
    )
  }

  return (
    <div className="space-y-1">
      {suggestions.map((s) => (
        <SuggestionCard key={s.id} suggestion={s} />
      ))}
    </div>
  )
}
