/**
 * StressTest — fires 10 complex client questions through the LIVE
 * AI engine (via the `engine:test-question` IPC) and lets the
 * existing renderer pipeline visualize each response with real
 * streaming, retrieval, and category classification.
 *
 * Different from DemoMode (scripted/fake) — this exercises the
 * actual model, RAG, and hedged-race code paths. Use it to verify
 * the UI under realistic latency and category variability.
 */
import { useState, useRef, useCallback } from 'react';
import { FlaskConical, Square } from 'lucide-react';
import { useMeetingStore } from '../stores/meeting-store';
import { STRESS_QUESTIONS } from '../lib/stress-test-questions';
import { buildTranscriptEntry } from '../lib/demo-script';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Wait between questions so the rep can see each suggestion settle. */
const PAUSE_BETWEEN_MS = 2500;

interface StressTestProps {
  variant?: 'cta' | 'compact';
}

export function StressTest({ variant = 'compact' }: StressTestProps) {
  const [isRunning, setIsRunning] = useState(false);
  const [currentIdx, setCurrentIdx] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const cancelledRef = useRef(false);

  const startMeeting = useMeetingStore((s) => s.startMeeting);
  const stopMeeting = useMeetingStore((s) => s.stopMeeting);
  const appendTranscript = useMeetingStore((s) => s.appendTranscript);
  const reset = useMeetingStore((s) => s.reset);

  const stop = useCallback(() => {
    cancelledRef.current = true;
    setIsRunning(false);
    setCurrentIdx(null);
    stopMeeting();
  }, [stopMeeting]);

  const run = useCallback(async () => {
    if (isRunning) return;
    cancelledRef.current = false;
    setErrorMsg(null);
    setIsRunning(true);
    reset();
    startMeeting();

    for (let i = 0; i < STRESS_QUESTIONS.length; i++) {
      if (cancelledRef.current) break;
      const q = STRESS_QUESTIONS[i];
      setCurrentIdx(i);

      // Append a "client" transcript entry so the UI shows what was asked
      const entry = buildTranscriptEntry('other', 'Stress Test Client', q.text);
      appendTranscript(entry);

      try {
        // Fire the LIVE engine. The suggestion arrives back via the
        // existing suggestion:stream / suggestion:new IPC events,
        // which useSuggestions() already wires into the store.
        await window.copilot?.test?.askQuestion({
          transcriptEntryId: entry.id,
          text: q.text,
          speakerName: 'Stress Test Client',
        });
      } catch (err: any) {
        const msg = err?.message ?? String(err);
        console.error('[StressTest]', msg);
        setErrorMsg(msg);
        // Stop on error so the user can see what broke (likely no API key)
        break;
      }

      // Pause so the user can read this answer before the next question fires
      if (i < STRESS_QUESTIONS.length - 1) {
        await sleep(PAUSE_BETWEEN_MS);
      }
    }

    setIsRunning(false);
    setCurrentIdx(null);
  }, [isRunning, reset, startMeeting, appendTranscript]);

  const ariaLabel = isRunning
    ? 'Stop stress test'
    : 'Run 10 complex questions through the AI engine';

  if (variant === 'cta') {
    return (
      <div className="w-full max-w-[300px]">
        <button
          onClick={isRunning ? stop : run}
          className="press-scale w-full inline-flex items-center justify-center gap-2 min-h-[36px] px-4 rounded-lg font-semibold transition-opacity duration-fast ease-out-expo hover:opacity-90"
          style={{
            backgroundColor: isRunning
              ? 'oklch(from var(--state-stop) l c h / 0.15)'
              : 'oklch(from var(--state-warn) l c h / 0.15)',
            color: isRunning ? 'var(--state-stop)' : 'var(--state-warn)',
            fontSize: '13px',
            border: `1px solid ${isRunning ? 'oklch(from var(--state-stop) l c h / 0.3)' : 'oklch(from var(--state-warn) l c h / 0.3)'}`,
          }}
          title={
            isRunning
              ? 'Stop stress test'
              : 'Hit the live AI with 10 complex questions'
          }
          aria-label={ariaLabel}
        >
          {isRunning ? (
            <>
              <Square size={13} aria-hidden="true" />
              Stop stress test
            </>
          ) : (
            <>
              <FlaskConical size={13} aria-hidden="true" />
              Run 10-question stress test
            </>
          )}
        </button>
        {currentIdx !== null && (
          <p className="t-eyebrow text-role-muted mt-2 text-center">
            Question {currentIdx + 1} of {STRESS_QUESTIONS.length} ·{' '}
            {STRESS_QUESTIONS[currentIdx].category}
          </p>
        )}
        {errorMsg && (
          <p
            className="t-caption mt-2 text-center leading-snug"
            style={{ color: 'var(--state-stop)' }}
          >
            {errorMsg}
          </p>
        )}
      </div>
    );
  }

  // Compact variant
  return (
    <button
      onClick={isRunning ? stop : run}
      className="press-scale inline-flex items-center gap-1.5 px-2.5 min-h-[28px] rounded text-[11px] font-medium transition-colors duration-fast ease-out-expo"
      style={{
        color: isRunning ? 'var(--state-stop)' : 'var(--state-warn)',
        backgroundColor: isRunning
          ? 'oklch(from var(--state-stop) l c h / 0.14)'
          : 'oklch(from var(--state-warn) l c h / 0.14)',
      }}
      title={
        isRunning
          ? `Stop stress test (on Q${(currentIdx ?? 0) + 1}/${STRESS_QUESTIONS.length})`
          : 'Run 10-question stress test'
      }
      aria-label={ariaLabel}
    >
      {isRunning ? (
        <>
          <Square size={11} aria-hidden="true" />
          Stop ({(currentIdx ?? 0) + 1}/{STRESS_QUESTIONS.length})
        </>
      ) : (
        <>
          <FlaskConical size={11} aria-hidden="true" />
          Stress test
        </>
      )}
    </button>
  );
}
