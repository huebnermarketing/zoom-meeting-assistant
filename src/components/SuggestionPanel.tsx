import { Lightbulb } from 'lucide-react';
import { useMeetingStore } from '../stores/meeting-store';
import { SuggestionCard } from './SuggestionCard';

export function SuggestionPanel() {
  const suggestions = useMeetingStore((s) => s.suggestions);
  const streamingText = useMeetingStore((s) => s.streamingText);
  const isRecording = useMeetingStore((s) => s.isRecording);

  // Active (non-dismissed) suggestions
  const activeSuggestions = suggestions.filter((s) => s.status !== 'dismissed');

  return (
    <div className="flex flex-col min-h-0" style={{ maxHeight: '45%' }}>
      {/* Header */}
      <div className="flex items-center gap-2 px-3 py-2 border-t border-white/10">
        <Lightbulb size={13} className="text-amber-400/60" />
        <h2 className="text-xs font-semibold text-white/50 uppercase tracking-wider">
          Suggested Responses
        </h2>
        {activeSuggestions.length > 0 && (
          <span className="text-[10px] bg-white/10 text-white/40 px-1.5 py-0.5 rounded-full">
            {activeSuggestions.length}
          </span>
        )}
      </div>

      {/* Suggestion list */}
      <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-2 min-h-0 scrollbar-thin">
        {/* Empty state */}
        {activeSuggestions.length === 0 && Object.keys(streamingText).length === 0 && (
          <div className="flex flex-col items-center justify-center py-6 text-white/15">
            <Lightbulb size={24} className="mb-2" />
            <p className="text-xs text-center leading-relaxed">
              {isRecording
                ? 'Suggestions will appear when the client asks a question'
                : 'Start listening to get AI suggestions'}
            </p>
          </div>
        )}

        {/* Currently streaming suggestions (not yet in suggestions array) */}
        {Object.entries(streamingText).map(([id, text]) => {
          // Check if this streaming ID is already in the finalized list
          const existing = suggestions.find((s) => s.id === id);
          if (existing) return null;

          return (
            <SuggestionCard
              key={`streaming-${id}`}
              suggestion={{
                id,
                text: '',
                isStreaming: true,
                triggeredBy: '',
                status: 'active',
                category: 'general',
                createdAt: Date.now(),
              }}
              streamingText={text}
            />
          );
        })}

        {/* Finalized suggestions */}
        {activeSuggestions.map((suggestion) => (
          <SuggestionCard
            key={suggestion.id}
            suggestion={suggestion}
            streamingText={streamingText[suggestion.id]}
          />
        ))}
      </div>
    </div>
  );
}
