/**
 * DemoMode — dev-only button that plays a scripted conversation
 * through the meeting store, exercising every suggestion-UI state:
 * streaming, finalized, accepted, dismissed, web-source, multiple
 * categories, both speaker roles. No backend / IPC needed.
 */
import { useState, useRef, useCallback } from 'react';
import { Play, Square, Sparkle } from 'lucide-react';
import { useMeetingStore } from '../stores/meeting-store';
import { DEMO_SCRIPT, buildTranscriptEntry } from '../lib/demo-script';

type DemoVariant = 'inline' | 'compact' | 'cta';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface DemoModeProps {
  /** 'cta' = prominent button (empty-state). 'compact' = small pill. 'inline' = text link. */
  variant?: DemoVariant;
}

export function DemoMode({ variant = 'compact' }: DemoModeProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const cancelledRef = useRef(false);

  const startMeeting = useMeetingStore((s) => s.startMeeting);
  const stopMeeting = useMeetingStore((s) => s.stopMeeting);
  const appendTranscript = useMeetingStore((s) => s.appendTranscript);
  const addSuggestion = useMeetingStore((s) => s.addSuggestion);
  const appendStreamingText = useMeetingStore((s) => s.appendStreamingText);
  const clearStreamingText = useMeetingStore((s) => s.clearStreamingText);
  const acceptSuggestion = useMeetingStore((s) => s.acceptSuggestion);
  const dismissSuggestion = useMeetingStore((s) => s.dismissSuggestion);
  const reset = useMeetingStore((s) => s.reset);

  const stop = useCallback(() => {
    cancelledRef.current = true;
    setIsPlaying(false);
    stopMeeting();
  }, [stopMeeting]);

  const play = useCallback(async () => {
    if (isPlaying) return;
    cancelledRef.current = false;
    setIsPlaying(true);
    reset();
    startMeeting();

    // Track the most recent transcript entry to associate suggestions
    let lastTranscriptId: string | null = null;

    for (const step of DEMO_SCRIPT) {
      if (cancelledRef.current) break;
      await sleep(step.delayMs);
      if (cancelledRef.current) break;

      switch (step.kind) {
        case 'transcript': {
          const entry = buildTranscriptEntry(step.speaker, step.speakerName, step.text);
          lastTranscriptId = entry.id;
          appendTranscript(entry);
          break;
        }

        case 'streaming': {
          // Stream chunks WITHOUT adding a suggestion record yet.
          // The renderer's pendingStreamingIds path will detect a
          // streamingText key with no matching suggestion and render
          // the in-progress preview for us.
          for (const chunk of step.chunks) {
            if (cancelledRef.current) break;
            await sleep(step.chunkDelayMs);
            appendStreamingText(step.suggestionId, chunk);
          }
          break;
        }

        case 'finalize': {
          // Add the final suggestion record. Once it lands in the
          // suggestions array, pendingStreamingIds drops this id and
          // the renderer switches to the indexed-by-triggerId path,
          // showing category, source badge, and action buttons.
          const finalSuggestion = {
            id: step.suggestionId,
            text: step.text,
            isStreaming: false,
            triggeredBy: lastTranscriptId ?? '',
            status: 'active' as const,
            category: step.category,
            createdAt: Date.now(),
            source: step.source,
            generationMs: step.generationMs,
          };
          addSuggestion(finalSuggestion);
          // Clear the streaming key so it doesn't double-render
          clearStreamingText(step.suggestionId);
          break;
        }

        case 'mark': {
          if (step.status === 'accepted') {
            acceptSuggestion(step.suggestionId);
          } else {
            dismissSuggestion(step.suggestionId);
          }
          break;
        }
      }
    }

    setIsPlaying(false);
  }, [
    isPlaying,
    reset,
    startMeeting,
    appendTranscript,
    addSuggestion,
    appendStreamingText,
    clearStreamingText,
    acceptSuggestion,
    dismissSuggestion,
  ]);

  const ariaLabel = isPlaying
    ? 'Stop demo conversation'
    : 'Play demo conversation';
  const onClick = isPlaying ? stop : play;

  // CTA variant — prominent button shown in the empty state.
  // The first thing the rep sees on a fresh open. Walks them through
  // every visual state (avatars, tints, streaming, used/dismissed).
  if (variant === 'cta') {
    return (
      <button
        onClick={onClick}
        className="press-scale inline-flex items-center gap-2 min-h-[36px] px-4 rounded-lg font-semibold text-white transition-opacity duration-fast ease-out-expo hover:opacity-90"
        style={{
          backgroundColor: 'var(--accent-active)',
          fontSize: '13px',
        }}
        title={isPlaying ? 'Stop demo' : 'Watch a scripted sales conversation'}
        aria-label={ariaLabel}
      >
        {isPlaying ? (
          <>
            <Square size={13} aria-hidden="true" />
            Stop demo
          </>
        ) : (
          <>
            <Sparkle size={13} aria-hidden="true" />
            Try a demo conversation
          </>
        )}
      </button>
    );
  }

  // Compact pill — used in the ControlBar footer for re-running.
  if (variant === 'compact') {
    return (
      <button
        onClick={onClick}
        className="press-scale inline-flex items-center gap-1.5 px-2.5 min-h-[28px] rounded text-[11px] font-medium transition-colors duration-fast ease-out-expo"
        style={{
          color: 'var(--accent-active)',
          backgroundColor: 'oklch(from var(--accent-active) l c h / 0.14)',
        }}
        title={isPlaying ? 'Stop demo' : 'Replay demo conversation'}
        aria-label={ariaLabel}
      >
        {isPlaying ? (
          <>
            <Square size={11} aria-hidden="true" />
            Stop demo
          </>
        ) : (
          <>
            <Play size={11} aria-hidden="true" />
            Demo
          </>
        )}
      </button>
    );
  }

  // Inline text link — discreet, used when other affordances exist.
  return (
    <button
      onClick={onClick}
      className="press-scale inline-flex items-center gap-1 px-1.5 py-0.5 rounded t-mono text-role-disabled hover:text-role-secondary transition-colors duration-fast ease-out-expo"
      title={isPlaying ? 'Stop demo' : 'Play scripted demo conversation'}
      aria-label={ariaLabel}
    >
      {isPlaying ? (
        <>
          <Square size={9} aria-hidden="true" />
          stop demo
        </>
      ) : (
        <>
          <Play size={9} aria-hidden="true" />
          demo
        </>
      )}
    </button>
  );
}
