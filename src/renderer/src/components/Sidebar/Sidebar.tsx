import React from 'react'
import { StatusBar } from './StatusBar'
import { SuggestionList } from './SuggestionList'
import { TranscriptFeed } from './TranscriptFeed'

export const Sidebar: React.FC = () => {
  return (
    <div className="flex flex-col h-screen bg-slate-900">
      <StatusBar />

      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Suggestions panel - top section */}
        <div className="border-b border-slate-700">
          <div className="px-3 py-2">
            <h2 className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              AI Suggestions
            </h2>
          </div>
          <div className="px-3 pb-2 max-h-[50vh] overflow-y-auto">
            <SuggestionList />
          </div>
        </div>

        {/* Transcript panel - bottom section */}
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="px-3 py-2">
            <h2 className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Live Transcript
            </h2>
          </div>
          <TranscriptFeed />
        </div>
      </div>
    </div>
  )
}
