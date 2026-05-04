/**
 * Scripted demo conversation for visualising the suggestion UI.
 *
 * Each step is either:
 *   - a transcript entry (client or you), or
 *   - an AI suggestion (with optional streaming, category, source, status)
 *
 * The runner replays these with realistic timing so the rep can see
 * every visual state: avatar circles, row tints, eyebrow categories,
 * streaming cursor, accepted/dismissed/used, web source badge.
 */
import type { TranscriptEntry, Suggestion, SuggestionCategory } from '../types';

export type DemoStep =
  | { kind: 'transcript'; speaker: 'me' | 'other'; speakerName: string; text: string; delayMs: number }
  | { kind: 'streaming'; suggestionId: string; chunks: string[]; chunkDelayMs: number; delayMs: number }
  | {
      kind: 'finalize';
      suggestionId: string;
      text: string;
      category: SuggestionCategory;
      source?: 'pdf' | 'text' | 'web';
      generationMs?: number;
      delayMs: number;
    }
  | { kind: 'mark'; suggestionId: string; status: 'accepted' | 'dismissed'; delayMs: number };

const sId = (n: number) => `demo-suggestion-${n}`;
const tId = (n: number) => `demo-transcript-${n}`;

export const DEMO_SCRIPT: DemoStep[] = [
  // ── Turn 1: greeting + accepted suggestion ─────────────────
  {
    kind: 'transcript',
    speaker: 'other',
    speakerName: 'Ishaan Thakkar',
    text: 'Hey, hello, how are you?',
    delayMs: 400,
  },
  {
    kind: 'streaming',
    suggestionId: sId(1),
    chunks: [
      'Hey! ',
      "I'm ",
      'doing well, ',
      'thanks ',
      'for asking. ',
      'How can I ',
      'help you today?',
    ],
    chunkDelayMs: 90,
    delayMs: 600,
  },
  {
    kind: 'finalize',
    suggestionId: sId(1),
    text: "Hey! I'm doing well, thanks for asking. How can I help you today?",
    category: 'general',
    generationMs: 2400,
    delayMs: 200,
  },
  {
    kind: 'mark',
    suggestionId: sId(1),
    status: 'accepted',
    delayMs: 800,
  },

  // ── Turn 2: you speaking — no suggestion ────────────────────
  {
    kind: 'transcript',
    speaker: 'me',
    speakerName: 'Jay Pandya',
    text: "Great to meet you. I'd love to learn more about what you're working on. Can you tell me about your business?",
    delayMs: 1500,
  },

  // ── Turn 3: pricing question — pdf-grounded ───────────────
  {
    kind: 'transcript',
    speaker: 'other',
    speakerName: 'Ishaan Thakkar',
    text: 'We run a small online retail brand. Quick question — what does pricing look like for the first month?',
    delayMs: 2200,
  },
  {
    kind: 'streaming',
    suggestionId: sId(2),
    chunks: [
      'For ',
      'the first ',
      '20 hours ',
      'each month, ',
      "we're ",
      'at $75 ',
      'an hour ',
      '— and ',
      'after ',
      'that ',
      'it drops ',
      'to $55 ',
      'an hour ',
      'for the rest ',
      'of the ',
      'month.',
    ],
    chunkDelayMs: 75,
    delayMs: 700,
  },
  {
    kind: 'finalize',
    suggestionId: sId(2),
    text: "For the first 20 hours each month, we're at $75 an hour — and after that it drops to $55 an hour for the rest of the month.",
    category: 'pricing_inquiry',
    source: 'pdf',
    generationMs: 2800,
    delayMs: 200,
  },

  // ── Turn 4: objection — handled, then dismissed ────────────
  {
    kind: 'transcript',
    speaker: 'other',
    speakerName: 'Ishaan Thakkar',
    text: 'Hmm. Honestly that feels a bit pricey for us right now.',
    delayMs: 3500,
  },
  {
    kind: 'streaming',
    suggestionId: sId(3),
    chunks: [
      'Totally ',
      'fair to ',
      'flag. ',
      'A lot ',
      'of folks ',
      'land ',
      'on us ',
      'after ',
      'getting ',
      'burned ',
      'by ',
      'cheaper ',
      'options. ',
      'Want me ',
      'to share ',
      'how the ',
      'first ',
      'engagement ',
      'usually ',
      'pays for ',
      'itself?',
    ],
    chunkDelayMs: 70,
    delayMs: 700,
  },
  {
    kind: 'finalize',
    suggestionId: sId(3),
    text: "Totally fair to flag. A lot of folks land on us after getting burned by cheaper options. Want me to share how the first engagement usually pays for itself?",
    category: 'objection_handling',
    source: 'pdf',
    generationMs: 3100,
    delayMs: 200,
  },
  {
    kind: 'mark',
    suggestionId: sId(3),
    status: 'dismissed',
    delayMs: 1400,
  },

  // ── Turn 5: feature question — web fallback source ────────
  {
    kind: 'transcript',
    speaker: 'other',
    speakerName: 'Ishaan Thakkar',
    text: 'Do you have any benchmarks comparing N8N to Zapier for ecommerce automations?',
    delayMs: 2800,
  },
  {
    kind: 'streaming',
    suggestionId: sId(4),
    chunks: [
      'Good ',
      'question. ',
      'Most ',
      'public ',
      'benchmarks ',
      'show ',
      'N8N ',
      'running ',
      '40-60% ',
      'cheaper ',
      'at scale ',
      'because ',
      "it's ",
      'self-hosted. ',
      'Happy ',
      'to pull ',
      'a ',
      'specific ',
      'comparison ',
      'for your ',
      'volume ',
      'after ',
      'this call.',
    ],
    chunkDelayMs: 65,
    delayMs: 700,
  },
  {
    kind: 'finalize',
    suggestionId: sId(4),
    text: "Good question. Most public benchmarks show N8N running 40-60% cheaper at scale because it's self-hosted. Happy to pull a specific comparison for your volume after this call.",
    category: 'feature_question',
    source: 'web',
    generationMs: 3500,
    delayMs: 200,
  },

  // ── Turn 6: closing question — active state at end ────────
  {
    kind: 'transcript',
    speaker: 'other',
    speakerName: 'Ishaan Thakkar',
    text: "Okay, this is helpful. What would the next step look like if we wanted to move forward this week?",
    delayMs: 3200,
  },
  {
    kind: 'streaming',
    suggestionId: sId(5),
    chunks: [
      'Easiest ',
      'path: ',
      'I send ',
      'over ',
      'a short ',
      'scoping ',
      'doc ',
      'today, ',
      'we kick ',
      'off ',
      'a 30-min ',
      'discovery ',
      'tomorrow, ',
      'and you ',
      'get a ',
      'fixed ',
      'quote ',
      'by end ',
      'of week. ',
      'Sound ',
      'good?',
    ],
    chunkDelayMs: 70,
    delayMs: 700,
  },
  {
    kind: 'finalize',
    suggestionId: sId(5),
    text: "Easiest path: I send over a short scoping doc today, we kick off a 30-min discovery tomorrow, and you get a fixed quote by end of week. Sound good?",
    category: 'closing_opportunity',
    source: 'pdf',
    generationMs: 2600,
    delayMs: 200,
  },
];

/** Total run time in ms — useful for showing a progress hint. */
export const DEMO_TOTAL_MS = DEMO_SCRIPT.reduce((sum, step) => {
  const stepMs =
    step.delayMs +
    (step.kind === 'streaming' ? step.chunks.length * step.chunkDelayMs : 0);
  return sum + stepMs;
}, 0);

/** Generate fresh transcript IDs so demo can be re-run. */
export function makeTranscriptId(): string {
  return tId(Math.floor(Math.random() * 1_000_000));
}

/** Build a transcript entry from a script step. */
export function buildTranscriptEntry(
  speaker: 'me' | 'other',
  speakerName: string,
  text: string
): TranscriptEntry {
  return {
    id: makeTranscriptId(),
    speaker,
    speakerName,
    text,
    timestamp: Date.now(),
    isFinal: true,
    confidence: 1,
  };
}

/** Build a placeholder suggestion (streaming state). */
export function buildPlaceholderSuggestion(
  id: string,
  triggeredBy: string,
  category: SuggestionCategory = 'general'
): Suggestion {
  return {
    id,
    text: '',
    isStreaming: true,
    triggeredBy,
    status: 'active',
    category,
    createdAt: Date.now(),
  };
}
