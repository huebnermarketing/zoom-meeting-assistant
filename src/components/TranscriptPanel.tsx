import { memo, useEffect, useMemo, useRef } from 'react';
import { FileDown, Check, RefreshCw, X, Globe, RotateCcw } from 'lucide-react';
import { useMeetingStore } from '../stores/meeting-store';
import { DemoMode } from './DemoMode';
import { StressTest } from './StressTest';
import {
  getCategoryLabel,
  getLatencyTier,
  LATENCY_COLOR_VAR,
  isUrgentCategory,
} from '../lib/categories';
import { getClientAvatarColor, getClientRowTint } from '../lib/speaker-color';
import type { TranscriptEntry, Suggestion } from '../types';

/**
 * TranscriptPanel — ChatGPT-style conversation thread.
 *
 * Each transcript entry renders as a bubble. When the entry is from the
 * client, any AI suggestion triggered by it is rendered directly below
 * (live-streamed if still generating, dismissed = greyed out, accepted = green).
 */
export function TranscriptPanel() {
  const transcript = useMeetingStore((s) => s.transcript);
  const interimEntry = useMeetingStore((s) => s.interimEntry);
  const isRecording = useMeetingStore((s) => s.isRecording);
  const suggestions = useMeetingStore((s) => s.suggestions);
  const streamingText = useMeetingStore((s) => s.streamingText);

  const scrollRef = useRef<HTMLDivElement>(null);
  const autoScrollRef = useRef(true);

  // Index suggestions by their triggering transcript entry ID for O(1) lookup.
  const suggestionsByTriggerId = useMemo(() => {
    const map = new Map<string, Suggestion>();
    for (const s of suggestions) {
      if (s.triggeredBy) map.set(s.triggeredBy, s);
    }
    return map;
  }, [suggestions]);

  // Index streaming text by triggeredBy so we can show partial replies before
  // the suggestion record arrives in `suggestions`.
  // The streaming map is keyed by suggestion ID, but we receive the suggestion
  // (with triggeredBy) at completion time. For mid-stream display we need to
  // associate streaming chunks with the LATEST client transcript entry that
  // doesn't yet have a finalized suggestion.
  const lastClientEntryId = useMemo(() => {
    for (let i = transcript.length - 1; i >= 0; i--) {
      if (transcript[i].speaker === 'other') return transcript[i].id;
    }
    return null;
  }, [transcript]);

  // Streaming IDs that are NOT yet in the finalized suggestions list
  const pendingStreamingIds = useMemo(() => {
    const finalIds = new Set(suggestions.map((s) => s.id));
    return Object.keys(streamingText).filter((id) => !finalIds.has(id));
  }, [streamingText, suggestions]);

  // The "current" suggestion is the most-recently-arrived suggestion
  // that is still active (not yet used or dismissed). It gets the
  // persistent focus ring so the rep always knows which one is the
  // one to act on right now.
  const currentSuggestionId = useMemo(() => {
    // suggestions are stored newest-first, so the first 'active' wins
    const current = suggestions.find(
      (s) => s.status === 'active' && !s.isStreaming
    );
    return current?.id ?? null;
  }, [suggestions]);

  // Auto-scroll to bottom when new content arrives
  useEffect(() => {
    if (autoScrollRef.current && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [transcript, interimEntry, suggestions, streamingText]);

  const handleScroll = () => {
    if (!scrollRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = scrollRef.current;
    const isAtBottom = scrollHeight - scrollTop - clientHeight < 40;
    autoScrollRef.current = isAtBottom;
  };

  const handleExport = async () => {
    if (!window.copilot?.transcript) return;
    try {
      const markdown = await window.copilot.transcript.exportMarkdown();
      await navigator.clipboard.writeText(markdown);
    } catch (err) {
      console.error('Export failed:', err);
    }
  };

  // Defined outside render so its reference is stable across renders;
  // critical for the TranscriptBubble memo to actually skip work.
  // (See module-scoped `formatTime` below.)

  return (
    <div className="flex flex-col flex-1 min-h-0 relative conversation-fade">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2">
        <h2 className="t-eyebrow text-role-muted">Conversation</h2>
        {transcript.length > 0 && (
          <button
            onClick={handleExport}
            className="t-eyebrow text-role-muted hover:text-role-secondary inline-flex items-center gap-1 transition-colors"
            title="Copy transcript to clipboard"
            aria-label="Copy transcript to clipboard"
          >
            <FileDown size={11} aria-hidden="true" />
            Export
          </button>
        )}
      </div>

      {/* Scrollable conversation thread */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-3 pb-3 space-y-5 min-h-0 scrollbar-thin"
      >
        {/* Empty state — shown before any conversation begins.
            Quiet onboarding: surface the assistant's three primary
            capabilities so the rep knows what to expect. */}
        {transcript.length === 0 && !interimEntry && (
          <div className="flex flex-col items-center justify-center h-full text-center px-6">
            {isRecording ? (
              <p className="t-caption text-role-muted">
                Listening for speech…
              </p>
            ) : (
              <>
                <p className="t-eyebrow text-role-muted mb-3">
                  When listening starts
                </p>
                <p className="t-body text-role-secondary mb-5 max-w-[260px]">
                  Your assistant surfaces ready-to-speak responses
                  the moment a question or objection comes in.
                </p>
                <ul className="t-caption text-role-muted space-y-1.5 text-left mb-6">
                  <li className="flex items-start gap-2">
                    <span
                      className="inline-block w-1 h-1 rounded-full mt-1.5 shrink-0"
                      style={{ background: 'var(--state-go)' }}
                      aria-hidden="true"
                    />
                    <span>Pricing &amp; budget questions</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span
                      className="inline-block w-1 h-1 rounded-full mt-1.5 shrink-0"
                      style={{ background: 'var(--state-warn)' }}
                      aria-hidden="true"
                    />
                    <span>Objection handling</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span
                      className="inline-block w-1 h-1 rounded-full mt-1.5 shrink-0"
                      style={{ background: 'var(--accent-active)' }}
                      aria-hidden="true"
                    />
                    <span>Feature &amp; capability questions</span>
                  </li>
                </ul>

                {/* Two test paths — dev only. Demo plays a scripted
                    fake conversation (instant). Stress test fires 10
                    complex questions through the LIVE AI engine. */}
                {import.meta.env.DEV && (
                  <div className="flex flex-col items-center gap-3">
                    <DemoMode variant="cta" />
                    <p className="t-eyebrow text-role-disabled">
                      No mic needed · Plays a scripted call
                    </p>

                    <div className="w-full flex items-center gap-2 my-1">
                      <span
                        className="flex-1 h-px"
                        style={{ background: 'var(--border-subtle)' }}
                      />
                      <span className="t-eyebrow text-role-disabled">or</span>
                      <span
                        className="flex-1 h-px"
                        style={{ background: 'var(--border-subtle)' }}
                      />
                    </div>

                    <StressTest variant="cta" />
                    <p className="t-eyebrow text-role-disabled">
                      Hits the live AI · Needs OpenAI key
                    </p>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Final transcript entries with inline AI suggestions */}
        {transcript.map((entry) => {
          const suggestion = suggestionsByTriggerId.get(entry.id);
          const isClientEntryWithoutSuggestionYet =
            entry.speaker === 'other' &&
            !suggestion &&
            entry.id === lastClientEntryId &&
            pendingStreamingIds.length > 0;

          return (
            <div key={entry.id} className="space-y-2">
              <TranscriptBubble entry={entry} formatTime={formatTime} />

              {/* Inline AI reply (if a suggestion exists for this client message) */}
              {suggestion && entry.speaker === 'other' && (
                <InlineSuggestion
                  suggestion={suggestion}
                  streamingText={streamingText[suggestion.id]}
                  isCurrent={suggestion.id === currentSuggestionId}
                />
              )}

              {/* Streaming preview before the suggestion record arrives — only
                  show on the LATEST client message so we don't double-render */}
              {isClientEntryWithoutSuggestionYet &&
                pendingStreamingIds.map((sid) => (
                  <InlineSuggestion
                    key={`stream-${sid}`}
                    isCurrent={false}
                    suggestion={{
                      id: sid,
                      text: '',
                      isStreaming: true,
                      triggeredBy: entry.id,
                      status: 'active',
                      category: 'general',
                      createdAt: Date.now(),
                    }}
                    streamingText={streamingText[sid] ?? ''}
                  />
                ))}
            </div>
          );
        })}

        {/* Interim entry (currently being spoken) */}
        {interimEntry && interimEntry.text !== '...' && (
          <TranscriptBubble entry={interimEntry} formatTime={formatTime} isInterim />
        )}

        {/* Listening indicator — soft peripheral presence whenever
            recording is on without an active interim. Three sequential
            opacity blinks (no bounce, no vertical translation). Honors
            reduced-motion via the global @media rule in globals.css. */}
        {isRecording && (!interimEntry || interimEntry.text === '...') && (
          <div
            className="flex items-center gap-2 t-eyebrow text-role-disabled py-1 mt-2"
            role="status"
            aria-live="polite"
          >
            <span className="flex gap-1" aria-hidden="true">
              <span
                className="w-1 h-1 rounded-full dot-blink"
                style={{ background: 'var(--text-muted)', animationDelay: '0ms' }}
              />
              <span
                className="w-1 h-1 rounded-full dot-blink"
                style={{ background: 'var(--text-muted)', animationDelay: '180ms' }}
              />
              <span
                className="w-1 h-1 rounded-full dot-blink"
                style={{ background: 'var(--text-muted)', animationDelay: '360ms' }}
              />
            </span>
            Listening
          </div>
        )}
      </div>
    </div>
  );
}

// Module-scoped: stable identity, friendly to memoized children.
const formatTime = (timestamp: number): string =>
  new Date(timestamp).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

// ─── Transcript Bubble (Client / You) ────────────────────────────

// Memoized so that adding a new entry only mounts the new bubble —
// existing bubbles skip render unless their props change.
const TranscriptBubble = memo(function TranscriptBubble({
  entry,
  formatTime,
  isInterim = false,
}: {
  entry: TranscriptEntry;
  formatTime: (ts: number) => string;
  isInterim?: boolean;
}) {
  const isMe = entry.speaker === 'me';
  const displayName = entry.speakerName || (isMe ? 'You' : 'Participant');

  // Voice differentiation is typographic + weight, not hue. "You" uses a
  // slightly higher weight on the eyebrow to mark first-person; the
  // prospect uses regular weight. No accent color on either.
  // Three-role visual differentiation: avatar circle (initial in
  // role-tinted bg) + tinted speaker name (using role color) +
  // soft row background wash (5% opacity). Reads in <100ms.
  const initial = (displayName?.charAt(0) ?? '?').toUpperCase();
  // Per-speaker consistent color: same client name → same hue
  // every time. Self stays neutral. AI is green (handled elsewhere).
  const clientColor = !isMe ? getClientAvatarColor(displayName) : '';
  const clientTint = !isMe ? getClientRowTint(displayName) : '';

  const avatarClass = isMe ? 'avatar avatar-self' : 'avatar';
  const avatarStyle = isMe ? undefined : { background: clientColor };
  const rowStyle = isMe ? undefined : { background: clientTint };

  const nameClass = isMe ? 't-eyebrow font-semibold' : 't-eyebrow';
  const nameStyle = isMe
    ? { color: 'var(--text-secondary)' }
    : { color: clientColor };

  return (
    <div
      className={`-mx-3 px-3 py-2 rounded ${isInterim ? 'opacity-50' : ''}`}
      style={rowStyle}
    >
      <div className="flex items-center gap-2 mb-1">
        <span className={avatarClass} style={avatarStyle} aria-hidden="true">
          {initial}
        </span>
        <span className={nameClass} style={nameStyle}>
          {isMe ? `${displayName} · You` : displayName}
        </span>
        <span className="t-mono text-role-disabled ml-auto">
          {formatTime(entry.timestamp)}
        </span>
      </div>

      <p className="t-body text-role-primary pl-7">
        {entry.text}
        {isInterim && (
          <span
            className="inline-block w-0.5 h-3.5 ml-0.5 cursor-fade align-text-bottom"
            style={{ background: 'var(--text-secondary)' }}
            aria-hidden="true"
          />
        )}
      </p>
    </div>
  );
});

// ─── Inline AI Suggestion (rendered below client message) ────────

function InlineSuggestion({
  suggestion,
  streamingText,
  isCurrent,
}: {
  suggestion: Suggestion;
  streamingText?: string;
  /** True for the latest unactioned suggestion — gets persistent focus ring */
  isCurrent: boolean;
}) {
  const dismissSuggestion = useMeetingStore((s) => s.dismissSuggestion);
  const acceptSuggestion = useMeetingStore((s) => s.acceptSuggestion);
  const restoreSuggestion = useMeetingStore((s) => s.restoreSuggestion);

  // Prefer the finalized suggestion text once it arrives; only show streaming
  // text while the suggestion is still mid-generation.
  const isStreaming = suggestion.isStreaming === true && !!streamingText && streamingText.length > 0;
  const displayText = isStreaming ? streamingText : suggestion.text || streamingText || '';
  const isDismissed = suggestion.status === 'dismissed';
  const isAccepted = suggestion.status === 'accepted';

  const categoryLabel = getCategoryLabel(suggestion.category);
  const latencyTier = getLatencyTier(suggestion.generationMs);
  const latencyColor = LATENCY_COLOR_VAR[latencyTier];
  const isUrgent = isUrgentCategory(suggestion.category) && !isAccepted && !isDismissed;

  const handleAccept = () => {
    acceptSuggestion(suggestion.id);
    window.copilot?.suggestions.accept(suggestion.id);
  };
  const handleDismiss = () => {
    dismissSuggestion(suggestion.id);
    window.copilot?.suggestions.dismiss(suggestion.id);
  };
  const handleRestore = () => {
    restoreSuggestion(suggestion.id);
  };
  const handleRegenerate = () => {
    window.copilot?.suggestions.regenerate(suggestion.id);
  };
  const handleCopy = () => {
    if (displayText) navigator.clipboard.writeText(displayText).catch(() => {});
  };

  // Indented assistant reply. Differentiation is typographic only — no
  // side-stripe, no Sparkles icon. The indent + lighter weight on the
  // eyebrow + ascending weight on the body text carry the hierarchy.
  // suggestion-arrive runs once on mount to draw the eye; honors
  // reduced-motion via the global rule.
  // Latest unactioned suggestion gets the stronger focus tint;
  // older / actioned suggestions use the base tint.
  const tintClass = isCurrent ? 'row-tint-ai-current' : 'row-tint-ai';

  return (
    <div
      className={`ml-6 mt-1 ${tintClass} px-3 py-2 rounded transition-[background-color,box-shadow] duration-base ease-out-expo suggestion-arrive ${
        isUrgent ? 'urgency-edge' : ''
      } ${isDismissed ? 'opacity-30' : 'opacity-100'}`}
    >
      {/* Eyebrow row with AI avatar — same structural rhythm as
          transcript bubbles so the two read as related. Identity
          on the left (avatar + ASSISTANT + Web), meta on the right. */}
      <div className="flex items-center gap-2 mb-1.5">
        <span className="avatar avatar-ai" aria-hidden="true">
          A
        </span>
        <span className="t-eyebrow" style={{ color: 'var(--state-go)' }}>
          Assistant
        </span>
        <span className="t-eyebrow text-role-muted">· {categoryLabel}</span>
        {suggestion.source === 'web' && (
          <span className="t-eyebrow text-role-muted inline-flex items-center gap-0.5">
            <Globe size={9} aria-hidden="true" />
            Web
          </span>
        )}

        <div className="flex items-center gap-2 ml-auto">
          {isAccepted ? (
            <span className="t-eyebrow" style={{ color: 'var(--state-go)' }}>
              Used
            </span>
          ) : isDismissed ? (
            <>
              <span className="t-eyebrow text-role-disabled line-through">
                Dismissed
              </span>
              <button
                onClick={handleRestore}
                className="press-scale t-eyebrow inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-role-secondary hover:text-role-primary hover:bg-white/5 transition-colors duration-fast ease-out-expo"
                title="Restore this suggestion"
                aria-label="Restore dismissed suggestion"
              >
                <RotateCcw size={9} aria-hidden="true" />
                Restore
              </button>
            </>
          ) : (
            suggestion.generationMs &&
            !isStreaming && (
              <span
                className="inline-flex items-center gap-1.5"
                title={`Generated in ${(suggestion.generationMs / 1000).toFixed(1)}s — ${latencyTier}`}
              >
                <span
                  className="inline-block w-1.5 h-1.5 rounded-full"
                  style={{ background: latencyColor }}
                  aria-hidden="true"
                />
                <span className="t-mono text-role-disabled">
                  {(suggestion.generationMs / 1000).toFixed(1)}s
                </span>
              </span>
            )
          )}
        </div>
      </div>

      {/* Reply text — the highest-value pixel on screen. Uses
          t-emphasis (16px / 500) to sit one tier above transcript
          body (14px / 400). Indented under the avatar column.
          Bullets stream live as a structured <ul> for proper a11y +
          glance-readable scanning. */}
      <div className={`pl-7 ${isDismissed ? 'opacity-60' : ''}`}>
        <SuggestionBulletList
          text={displayText}
          isStreaming={isStreaming}
          isDismissed={isDismissed}
        />
      </div>

      {/* Action buttons — Use is the primary CTA (filled green),
          Copy/Redo demoted to ghost text-only, Dismiss icon-only at
          far right. Cuts decision friction during a live call. */}
      {!isAccepted && !isDismissed && !isStreaming && displayText && (
        <div className="flex items-center gap-1.5 mt-3 pl-7">
          <button
            onClick={handleAccept}
            className="press-scale inline-flex items-center gap-1.5 min-h-[30px] px-3 rounded font-semibold text-white transition-opacity duration-fast ease-out-expo hover:opacity-90"
            style={{ backgroundColor: 'var(--state-go)', fontSize: '12px' }}
            title="Mark as used (primary action)"
            aria-label="Mark suggestion as used"
          >
            <Check size={12} aria-hidden="true" />
            Use
          </button>
          <button
            onClick={handleCopy}
            className="press-scale inline-flex items-center min-h-[28px] px-2 rounded text-[11px] text-role-muted hover:text-role-secondary transition-colors duration-fast ease-out-expo"
            title="Copy to clipboard"
            aria-label="Copy suggestion to clipboard"
          >
            Copy
          </button>
          <button
            onClick={handleRegenerate}
            className="press-scale inline-flex items-center gap-1 min-h-[28px] px-2 rounded text-[11px] text-role-muted hover:text-role-secondary transition-colors duration-fast ease-out-expo"
            title="Generate a different suggestion"
            aria-label="Regenerate suggestion"
          >
            <RefreshCw size={10} aria-hidden="true" />
            Redo
          </button>
          <button
            onClick={handleDismiss}
            className="ml-auto icon-button"
            title="Dismiss"
            aria-label="Dismiss suggestion"
          >
            <X size={12} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Renders the AI suggestion text as an accessible bullet <ul>.
 *
 * Tolerant of multiple separator styles produced by different models:
 *   1. "• one\n• two\n• three"   (preferred — newline-separated)
 *   2. "• one • two • three"     (inline-separated, all on one line)
 *   3. mixed: "• one\n• two • three"
 *   4. legacy prose with no markers — rendered as a single <li>
 *
 * The streaming caret is attached to the last <li> so users see live token
 * arrival without breaking the bullet structure.
 */
function SuggestionBulletList({
  text,
  isStreaming,
  isDismissed,
}: {
  text: string;
  isStreaming: boolean;
  isDismissed: boolean;
}) {
  // Two-pass parse:
  //   Pass 1: split on newlines (handles canonical "• a\n• b").
  //   Pass 2: within each line, split on inline "• " markers (handles
  //           models that emit "• a • b • c" all on one line).
  // The inline regex requires the bullet to be preceded by start-of-string
  // OR whitespace, so it never splits on stray "•" inside content.
  const lines = text
    .split(/[\n\r]+/)
    .flatMap((line) => line.split(/(?:^|\s)•\s+/))
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const colorClass = isDismissed ? 'text-role-muted' : 'text-role-primary';

  // Empty state — show placeholder or just the streaming caret.
  if (lines.length === 0) {
    return (
      <p className={`t-emphasis ${colorClass}`}>
        {isStreaming ? (
          <span
            className="inline-block w-0.5 h-4 cursor-fade align-text-bottom"
            style={{ background: 'var(--text-secondary)' }}
            aria-hidden="true"
          />
        ) : (
          '...'
        )}
      </p>
    );
  }

  return (
    <ul
      className={`t-emphasis ${colorClass} list-disc pl-5 marker:text-role-muted space-y-1`}
    >
      {lines.map((line, i) => {
        const isLast = i === lines.length - 1;
        return (
          <li key={i}>
            {line}
            {isStreaming && isLast && (
              <span
                className="inline-block w-0.5 h-4 ml-0.5 cursor-fade align-text-bottom"
                style={{ background: 'var(--text-secondary)' }}
                aria-hidden="true"
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}
