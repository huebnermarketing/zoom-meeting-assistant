import { Check, RefreshCw, X, Globe } from 'lucide-react';
import { useMeetingStore } from '../stores/meeting-store';
import { getCategoryLabel } from '../lib/categories';
import type { Suggestion } from '../types';

interface SuggestionCardProps {
  suggestion: Suggestion;
  streamingText?: string;
}

export function SuggestionCard({ suggestion, streamingText }: SuggestionCardProps) {
  const dismissSuggestion = useMeetingStore((s) => s.dismissSuggestion);
  const acceptSuggestion = useMeetingStore((s) => s.acceptSuggestion);

  const isStreaming = !!streamingText;
  const displayText = streamingText || suggestion.text;
  const isDismissed = suggestion.status === 'dismissed';
  const isAccepted = suggestion.status === 'accepted';

  const categoryLabel = getCategoryLabel(suggestion.category);

  const handleAccept = () => {
    acceptSuggestion(suggestion.id);
    window.copilot?.suggestions.accept(suggestion.id);
  };

  const handleDismiss = () => {
    dismissSuggestion(suggestion.id);
    window.copilot?.suggestions.dismiss(suggestion.id);
  };

  const handleRegenerate = () => {
    window.copilot?.suggestions.regenerate(suggestion.id);
  };

  if (isDismissed) return null;

  return (
    <div
      className={`px-3 py-2 transition-opacity ${
        isAccepted ? 'opacity-60' : ''
      }`}
    >
      {/* Eyebrow row — monochrome typographic label */}
      <div className="flex items-center gap-2 mb-1">
        <span className="t-eyebrow text-role-muted">{categoryLabel}</span>
        {suggestion.source === 'web' && (
          <span className="t-eyebrow text-role-muted inline-flex items-center gap-0.5">
            <Globe size={9} aria-hidden="true" />
            Web
          </span>
        )}
        <div className="flex items-center gap-2 ml-auto">
          {suggestion.generationMs && !isStreaming && (
            <span className="t-mono text-role-disabled">
              {(suggestion.generationMs / 1000).toFixed(1)}s
            </span>
          )}
          {isAccepted && (
            <span className="t-eyebrow" style={{ color: 'var(--state-go)' }}>
              Used
            </span>
          )}
        </div>
      </div>

      {/* Suggestion text — the highest-value pixel on screen.
          Bullets are streamed live as a structured <ul> for proper a11y +
          glance-readable scanning. Each line in `displayText` produces one
          <li>. Mid-stream the last bullet may be partial; we attach the
          streaming caret to it. */}
      <BulletList text={displayText} isStreaming={isStreaming} />
      {/* When the model hasn't emitted any bullet text yet, we still want
          a visible caret so the user sees something is happening. */}
      {isStreaming && displayText.length === 0 && (
        <span
          className="inline-block w-0.5 h-4 cursor-fade align-text-bottom"
          style={{ background: 'var(--text-secondary)' }}
          aria-hidden="true"
        />
      )}

      {/* Action buttons */}
      {!isAccepted && (
        <div className="flex items-center gap-1 px-2 pb-2 mt-1">
          <button
            onClick={handleAccept}
            disabled={isStreaming}
            className="press-scale inline-flex items-center gap-1 min-h-[32px] px-3 rounded text-[11px] font-medium disabled:opacity-30 transition-colors duration-fast ease-out-expo"
            style={{
              color: 'var(--state-go)',
              backgroundColor: 'oklch(from var(--state-go) l c h / 0.15)',
            }}
            title="Mark as used"
            aria-label="Mark suggestion as used"
          >
            <Check size={12} aria-hidden="true" />
            Use
          </button>
          <button
            onClick={handleRegenerate}
            disabled={isStreaming}
            className="press-scale inline-flex items-center gap-1 min-h-[32px] px-3 rounded text-[11px] text-role-muted hover:text-role-secondary hover:bg-white/5 disabled:opacity-30 transition-colors duration-fast ease-out-expo"
            title="Generate a different suggestion"
            aria-label="Regenerate suggestion"
          >
            <RefreshCw size={12} aria-hidden="true" />
            Redo
          </button>
          <button
            onClick={handleDismiss}
            className="ml-auto icon-button"
            title="Dismiss"
            aria-label="Dismiss suggestion"
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Renders bullet-format suggestion text as an accessible <ul>.
 *
 * Input format (from model): "• point one\n• point two\n• point three"
 *
 * Tolerant of multiple separator styles produced by different models:
 *   1. "• one\n• two\n• three"   (preferred — newline-separated)
 *   2. "• one • two • three"     (inline-separated, all on one line)
 *   3. mixed: "• one\n• two • three"
 *   4. "- one\n- two" (dash markers) or "* one\n* two" (asterisk)
 *   5. legacy prose with no markers — rendered as a single <li>
 *
 * The streaming caret is attached to the last <li> so users see live token
 * arrival without breaking the bullet structure.
 */
function BulletList({ text, isStreaming }: { text: string; isStreaming: boolean }) {
  // Two-pass parse:
  //   Pass 1: split into lines on newlines (handles canonical "• a\n• b").
  //   Pass 2: within each line, split again on inline "• " markers (handles
  //           models that emit "• a • b • c" all on one line).
  // The inline regex requires the bullet to be preceded by start-of-string
  // OR whitespace, so it never splits on stray "•" inside content.
  const lines = text
    .split(/[\n\r]+/)
    .flatMap((line) => line.split(/(?:^|\s)•\s+/))
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  if (lines.length === 0) {
    // Nothing to render yet — caller renders the standalone caret.
    return null;
  }

  return (
    <ul className="t-emphasis text-role-primary list-disc pl-5 marker:text-role-muted space-y-0.5">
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
