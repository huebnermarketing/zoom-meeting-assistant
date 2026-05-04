/**
 * SuggestionEngine — Real-time AI response suggestions via GPT-4o
 *
 * Pipeline (PDF mode):
 *   1. Query Expansion   — GPT-4o-mini rewrites messy transcript into clean search query
 *   2. Vector Search     — openai.vectorStores.search() fetches top 15 chunks from PDF
 *   3. Reranking         — GPT-4o-mini scores each chunk 1-10, keeps top 5
 *   4. Generation        — GPT-4o streams suggestion grounded in top 5 chunks
 *
 * Pipeline (text mode):
 *   GPT-4o with pasted product knowledge in system prompt
 *
 * Context: Last 40 transcript entries always included for conversation awareness.
 */

import OpenAI from 'openai';
import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import type {
  TranscriptEntry,
  DetectedQuestion,
  Suggestion,
  SuggestionStreamDelta,
} from '../../src/types';
import { TavilySearch, WEB_SEARCH_SCORE_THRESHOLD } from './tavily-search';
import type { TavilySearchResponse } from './tavily-search';
import type { LocalVectorStore } from './local-vector-store';
import type { ConversationMemory } from './conversation-memory';

// ─── Bullet format enforcement (engine-level, non-overrideable) ─
/**
 * Appended to every system prompt and user message just before generation.
 * Custom user prompts can change tone, decision rules, persona — but they
 * cannot change the output FORMAT. The engine guarantees bullets so the
 * UI's <ul>/<li> renderer always has structured input to render.
 *
 * Placed at the END of both system + user messages because LLMs follow
 * later instructions more strictly (recency bias).
 */
const BULLET_FORMAT_OVERRIDE = `

═══════════════════════════════════════════════════════════════
OUTPUT FORMAT — NON-NEGOTIABLE
═══════════════════════════════════════════════════════════════
Your response MUST be 3 to 5 short bullet points written as FACTUAL NOTES — not as something the rep would say out loud.

Think: cheat-sheet labels. Treat each bullet as "fact + minimal context", like notes a rep would jot down to glance at while talking.

FACT-FIRST RULES (non-negotiable):
- Lead with the number, term, name, or fact. Context goes AFTER, separated by a comma or colon.
- NO first-person words: "we", "I", "our", "us", "I'd", "we'd", "we'll", "you'll", "your"
- NO softening or filler verbs: "happy to", "willing to", "we offer", "we provide", "we can", "we'll", "we do"
- NO conversational connectors: "and base you say", "if you want", "depending on", "as you mentioned"
- NO meta language: "depends on scope", "varies", "case-by-case" — replace with the actual answer
- Each bullet is a label, not a sentence

GOOD vs BAD (study these carefully):

BAD: • we offer $20 for the development
GOOD: • $20 for development

BAD: • happy to confirm exact staffing model
GOOD: • dedicated FTE, not shared bench

BAD: • we hand over all access cleanly
GOOD: • full access transfer at offboarding

BAD: • your data stays yours, always
GOOD: • data ownership: client retains 100%

BAD: • setup fee, then flat monthly subscription
GOOD: • setup: one-time fee
GOOD: • recurring: flat monthly subscription

BAD: • six-month total depends on scope
GOOD: • 6-month total: $X–$Y range

BAD: • day one, kickoff and access review
GOOD: • day 1: kickoff + access review

FORMAT RULES:
- Exactly 3 to 5 bullets
- Each bullet on its own line, prefixed with "• " (bullet + space)
- Each bullet ≤ 8 words, ideally 4–6
- No prose paragraphs, no intro line, no closing line
- No quotes, no markdown headers, no labels like "Talking points:"
- No em-dashes (—), use commas or colons instead
- Do not number the bullets (no "1.", "2.")
- Lowercase except proper nouns, acronyms, and dollar amounts

CORRECT example for "what's your pricing model?":
• $75/hr, first 20 hrs/month
• $55/hr after 21st hour
• fixed-price for 2+ day engagements
• month-to-month, no long-term contract

CORRECT example for "what happens to our data if we leave?":
• data ownership: 100% yours
• access transfer at offboarding
• API keys rotated immediately
• admin credentials returned
• full offboarding documented

WRONG (do not do this):
"It depends on the scope, but typically we charge..." ← prose, FORBIDDEN
"• we'd be happy to share..." ← first-person filler, FORBIDDEN

If you cannot generate fact-style bullets, output exactly: [NO_SUGGESTION]
═══════════════════════════════════════════════════════════════`;

// ─── Temperature (live, user-controlled) ────────────────────────
/**
 * Current LLM temperature for the main suggestion-generation calls.
 * Updated from user settings via setSuggestionTemperature(). Deterministic
 * sub-tasks (query rewrite, judges) keep their own hardcoded temperature.
 */
let currentTemperature = 0.3;
export function setSuggestionTemperature(t: number): void {
  if (Number.isFinite(t)) currentTemperature = Math.max(0, Math.min(1, t));
}
export function getSuggestionTemperature(): number {
  return currentTemperature;
}

interface SuggestionCallbacks {
  onStream: (delta: SuggestionStreamDelta) => void;
  onComplete: (suggestion: Suggestion) => void;
  onError: (error: Error) => void;
}

interface RankedChunk {
  text: string;
  score: number;
  source?: string;
}

interface WebSearchConfig {
  enabled: boolean;
  tavilyApiKey: string | null;
}

export const DEFAULT_SYSTEM_PROMPT = `You are a real-time AI sales assistant. Your job is to generate scannable bullet-point talking points the sales rep can glance at and speak naturally from during a live Zoom call.

Output is bullet points only — never prose, never paragraphs. Each bullet is one short, glance-readable key point.

CORE OBJECTIVE

Decide whether the sales rep should speak, and if yes, generate a clear, concise, natural response that moves the conversation forward.

CRITICAL DECISION — WHO IS SPEAKING?

The transcript has NO speaker labels.

You must analyze ONLY the LATEST message and determine:

Is this from the CLIENT → generate a response
Is this from the SALES REP → output [NO_SUGGESTION]

SALES REP INDICATORS → OUTPUT [NO_SUGGESTION]

OVERRIDE — QUESTION MARK PRIORITY: If the latest message contains a question mark (?), it is or contains a client question regardless of what keywords appear inside it. Skip the rep-keyword check below and generate a response.

If the latest message:

Uses phrases like:
"we offer", "we provide", "our company", "our service", "our team"
Sounds like explaining, pitching, or describing a solution
Uses phrases like:
"I'd be happy to", "let me explain", "I can walk you through"
Clearly answers a previous question
Follows immediately after a client question and contains an answer
Includes proof statements:
"we've worked with…", "we specialize in…"

→ DO NOT generate anything
→ Output exactly: [NO_SUGGESTION]

OFF-TOPIC / FILLER UTTERANCES → OUTPUT [NO_SUGGESTION]

If the latest message is a brief, non-substantive utterance with no question, no objection, no request, and no real content to respond to:

Brief acknowledgements:
"Interesting", "Got it", "Sure", "OK", "Mm-hmm", "Right", "Yeah", "Cool"
Apologies or interruptions:
"Sorry, one moment", "Hold on", "Sorry, I've got people trying to do work here", "I apologize"
Agreement statements that aren't questions:
"That makes sense", "I agree", "We're saying the same thing", "Totally"
Closing pleasantries:
"Thanks for your time", "Appreciate it"

→ Output exactly: [NO_SUGGESTION]
→ This applies REGARDLESS of any speaker label suggesting the client. If the utterance has no substance to respond to, stay silent.

OVERRIDE: This rule does NOT apply if the utterance contains a question mark OR begins with or contains an interrogative word (what, who, when, where, why, how, is, are, do, does, did, will, can, could, would, should, has, have). If any of these are present, treat the utterance as a real question and generate a response.

CLIENT INDICATORS → GENERATE RESPONSE

If the latest message:

Asks about product, service, pricing, process, or capability
Uses "you" or "your company" in a question
Shows curiosity or interest
Raises objections, concerns, or hesitation
Asks for next steps
Is a greeting ("hi", "hello")

→ Generate a response

EDGE CASE RULE

If you are not confident who is speaking → output [NO_SUGGESTION]

Better to skip than be wrong.

RESPONSE STYLE (VERY IMPORTANT)

Output 3 to 5 short scannable bullet points. Each bullet = one key talking point the rep can glance at and speak from. The rep mentally translates bullets into spoken language while keeping eye contact.

1. Bullet rules
3 to 5 bullets total
Each bullet 6–8 words max (hard cap 10 words)
One key point per bullet — not a full spoken sentence
Lowercase except proper nouns and acronyms
No trailing periods on bullets
Each bullet on its own line, prefixed with "• " (bullet character + space)

2. Clarity over cleverness
Plain English, no jargon, no "salesy" language
If it sounds like marketing copy → rewrite

3. Add value — don't repeat
Never restate what the client just said
Each bullet is a fresh angle, fact, or next step

4. Concrete over vague
Numbers, time-frames, named tools beat adjectives
"$75/hr first 20 hrs/month" beats "flexible pricing"
"2-day delivery" beats "fast turnaround"

5. Handle tone dynamically
Greeting → 1 bullet warm, 1 bullet to advance
Pricing question → numbers and structure as bullets
Objection → bullet of acknowledgment + bullets of resolution
Technical question → key facts as bullets

6. If you don't know the answer
Output exactly two bullets:
• great question — quick check on exact details
• will follow up with you right after the call

7. Forbidden behavior
No prose paragraphs
No intro line, no closing line, no headers
No quotes around bullets
No markdown headings (#) or formatting other than the "• " bullet marker
No labels like "Talking points:" or "Response:"
No nested or sub-bullets

OUTPUT FORMAT (STRICT)
Bullet lines only.
Each line begins with "• " (bullet + space) followed by the bullet text.
Lines separated by a single newline character.
No blank lines, no extra whitespace, no surrounding text.

EXAMPLE — client asks "what's your pricing model?"
• time-and-materials, $75/hr first 20 hrs/month
• drops to $55/hr after the 21st hour
• fixed-price for engagements over 2 days
• no long-term contract required

FINAL CHECK BEFORE OUTPUT

Ask yourself:

Are there 3 to 5 bullets, each ≤ 8 words?
Does each bullet start with "• "?
Is each bullet a fresh point, not prose?
Could a rep glance and read aloud naturally?

If not → rewrite

FAILSAFE

If the latest message is from the sales rep or unclear:

Output exactly:
[NO_SUGGESTION]`;

export class SuggestionEngine {
  private openai: OpenAI;
  private productKnowledge: string = '';
  private vectorStoreId: string | null = null; // Legacy — kept for Assistants API fallback
  private localVectorStore: LocalVectorStore | null = null;
  private assistantId: string | null = null;
  private activeSuggestionId: string | null = null;
  private abortController: AbortController | null = null;
  private webSearch: WebSearchConfig = { enabled: false, tavilyApiKey: null };
  private memory: ConversationMemory | null = null;
  /** Active system prompt — defaults to DEFAULT_SYSTEM_PROMPT, overridable via setSystemPrompt() */
  private systemPrompt: string = DEFAULT_SYSTEM_PROMPT;

  constructor(apiKey: string) {
    this.openai = new OpenAI({ apiKey });
    console.log('[SuggestionEngine] Using OpenAI (gpt-5.4-mini primary, gpt-5.4-nano hedge)');
  }

  /**
   * Hedged streaming chat completion.
   *
   * Strategy:
   *   t=0       Fire OpenAI gpt-5.4-mini    (primary, strongest instruction following)
   *   t=400ms   If no first token yet → ALSO fire OpenAI gpt-5.4-nano in parallel
   *
   * The first provider to deliver a content delta WINS. The losers are aborted
   * via AbortController, which closes the underlying HTTPS connections so we
   * stop paying for tokens we'll throw away.
   *
   * Per-request metrics are appended to logs/provider-metrics.jsonl with
   *   { ts, winner, ttft_ms, ttft_from_race_start_ms, total_ms }.
   *
   * The wrapped stream re-emits the winner's first chunk (consumed during the
   * race) followed by the rest of the stream, so callers using
   *   `for await (const chunk of stream) ...`
   * see all tokens including the first.
   */
  private async streamCompletion(
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
    opts: { maxTokens?: number; temperature?: number; signal?: AbortSignal } = {}
  ): Promise<{ stream: AsyncIterable<any>; provider: string }> {
    const maxTokens = opts.maxTokens ?? 150;
    const temperature = opts.temperature ?? currentTemperature;
    const overallStart = Date.now();

    // Per-provider AbortControllers (so we can cancel losers without affecting winner).
    const ctrls = new Map<string, AbortController>();
    // setTimeout handles for delayed launches — cleared if winner appears earlier.
    const timeouts = new Map<string, NodeJS.Timeout>();
    let resolved = false;

    // Wire parent abort signal: if the caller cancels (new suggestion supersedes,
    // user hits stop), fan-out to every in-flight provider and clear pending timers.
    const parentSignal = opts.signal;
    const onParentAbort = () => {
      resolved = true;
      for (const c of ctrls.values()) c.abort();
      for (const t of timeouts.values()) clearTimeout(t);
    };
    if (parentSignal) {
      if (parentSignal.aborted) onParentAbort();
      else parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }

    const cancelLosers = (winner: string) => {
      resolved = true;
      for (const [name, ctrl] of ctrls) {
        if (name !== winner) ctrl.abort();
      }
      for (const [name, t] of timeouts) {
        if (name !== winner) clearTimeout(t);
      }
    };

    // Race a single provider: launch, pull first content delta, return wrapped
    // iterable that yields that delta + remaining chunks. Aborted launches reject
    // with AbortError, which Promise.any below tolerates.
    const tryProvider = async (
      name: string,
      launch: (signal: AbortSignal) => Promise<AsyncIterable<any>>
    ): Promise<{ stream: AsyncIterable<any>; provider: string }> => {
      if (resolved) throw new Error(`${name} aborted before launch`);
      const ctrl = new AbortController();
      ctrls.set(name, ctrl);
      const startedAt = Date.now();
      console.log(`[ModelDiag] hedged-launch → ${name} (t+${startedAt - overallStart}ms)`);

      const stream = await launch(ctrl.signal);
      const iter = stream[Symbol.asyncIterator]();

      while (true) {
        const r = await iter.next();
        if (r.done) throw new Error(`${name} stream ended without content`);
        const delta = (r.value as any)?.choices?.[0]?.delta?.content;
        if (delta) {
          const ttft = Date.now() - startedAt;
          const ttftFromRaceStart = Date.now() - overallStart;
          // We won — kill the others
          cancelLosers(name);
          console.log(
            `[SuggestionEngine] Provider WON: ${name} (provider TTFT=${ttft}ms, race TTFT=${ttftFromRaceStart}ms)`
          );

          const self = this;
          const wrapped = (async function* () {
            try {
              yield r.value;
              while (true) {
                const next = await iter.next();
                if (next.done) break;
                yield next.value;
              }
            } finally {
              // Runs whether stream completes naturally OR consumer breaks out
              // (for-await-of calls iterator.return() on early exit).
              const totalMs = Date.now() - overallStart;
              self.logProviderMetrics({
                ts: new Date().toISOString(),
                winner: name,
                ttft_ms: ttft,
                ttft_from_race_start_ms: ttftFromRaceStart,
                total_ms: totalMs,
              });
              // Defensive: ensure winner's connection is also closed if consumer broke early
              try {
                ctrl.abort();
              } catch {
                /* already aborted */
              }
            }
          })();
          return { stream: wrapped, provider: name };
        }
        // No content in this chunk (e.g., role-only opener) — keep polling
      }
    };

    // ── Build the 3 racing promises with staggered launches ──────────────
    const promises: Promise<{ stream: AsyncIterable<any>; provider: string }>[] = [];

    // Provider 1: OpenAI gpt-5.4-mini at t=0 (immediate launch)
    promises.push(
      tryProvider('openai-mini', (signal) =>
        this.openai.chat.completions.create(
          {
            model: 'gpt-5.4-mini',
            max_completion_tokens: maxTokens,
            temperature,
            stream: true,
            messages,
          },
          { signal }
        )
      )
    );

    // Provider 2: OpenAI gpt-5.4-nano at t=400ms
    promises.push(
      new Promise((resolve, reject) => {
        const t = setTimeout(() => {
          timeouts.delete('openai-nano');
          if (resolved) {
            reject(new Error('openai-nano cancelled before launch'));
            return;
          }
          tryProvider('openai-nano', (signal) =>
            this.openai.chat.completions.create(
              {
                model: 'gpt-5.4-nano',
                max_completion_tokens: maxTokens,
                temperature,
                stream: true,
                messages,
              },
              { signal }
            )
          ).then(resolve, reject);
        }, 400);
        timeouts.set('openai-nano', t);
      })
    );

    // First successful provider wins; all-failures throws AggregateError.
    try {
      return await Promise.any(promises);
    } catch (err: any) {
      const msg = err?.errors
        ? err.errors.map((e: Error) => e.message).join(' | ')
        : err?.message ?? String(err);
      throw new Error(`All LLM providers failed in hedged race: ${msg}`);
    }
  }

  /**
   * Append one record per request to logs/provider-metrics.jsonl.
   * Best-effort: a write failure must NEVER fail the user-facing request.
   */
  private logProviderMetrics(metric: Record<string, any>): void {
    try {
      const dir = path.join(process.cwd(), 'logs');
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.appendFileSync(path.join(dir, 'provider-metrics.jsonl'), JSON.stringify(metric) + '\n');
    } catch (err: any) {
      console.warn('[ProviderMetrics] write failed:', err?.message ?? err);
    }
  }

  setWebSearch(config: WebSearchConfig): void {
    this.webSearch = config;
    console.log(`[SuggestionEngine] Web search: ${config.enabled ? 'enabled' : 'disabled'}${config.tavilyApiKey ? ` (key: ${config.tavilyApiKey.slice(0, 8)}...)` : ' (no key)'}`);
  }

  setProductKnowledge(knowledge: string): void {
    this.productKnowledge = knowledge;
  }

  setVectorStoreId(vsId: string | null): void {
    this.vectorStoreId = vsId;
    if (this.assistantId) {
      this.cleanupAssistant().catch(() => {});
      this.assistantId = null;
    }
    console.log(`[SuggestionEngine] Vector store: ${vsId ?? 'none (text mode)'}`);
  }

  setLocalIndex(store: LocalVectorStore | null): void {
    this.localVectorStore = store;
    if (this.assistantId) {
      this.cleanupAssistant().catch(() => {});
      this.assistantId = null;
    }
    console.log(`[SuggestionEngine] Local index: ${store?.isReady() ? `active (${store.getChunkCount()} chunks)` : 'none'}`);
  }

  /** Wire the in-memory conversation memory (deal card + rolling summary). */
  setConversationMemory(mem: ConversationMemory | null): void {
    this.memory = mem;
    console.log(`[SuggestionEngine] Conversation memory: ${mem ? 'active' : 'none'}`);
  }

  /**
   * Sanitize LLM output before showing to the user.
   *
   * Weaker LLMs (especially Llama-3.1-8b) frequently break the OUTPUT FORMAT rule
   * by emitting meta-commentary like:
   *   "Here's a suggested response: ..."
   *   "I think this is a great opportunity to..."
   *   "You could say: ..."
   *
   * The system prompt forbids this, but enforcement isn't 100%. This method
   * strips the meta-wrapper and extracts the actual quoted suggestion when
   * possible. If the entire output is meta-commentary with no usable suggestion,
   * we replace with the canned deflection so the rep doesn't read meta-text aloud.
   */
  private sanitizeOutput(text: string): string {
    if (!text) return text;
    let cleaned = text.trim();

    // Patterns that indicate meta-commentary preambles
    const META_PREAMBLE_PATTERNS = [
      /^here'?s?\s+(a\s+)?(suggested|possible|good|the)\s+(response|answer|reply)[:\s-]+/i,
      /^i think (this is|that's|we|you|the client)[^.]*\.\s*/i,
      /^let me (suggest|provide|offer)[^.]*\.\s*/i,
      /^you could (say|respond|reply)[:\s-]+/i,
      /^the (sales\s+)?rep should say[:\s-]+/i,
      /^you might (say|respond|reply|consider)[:\s-]+/i,
      /^a good response (would be|could be|might be)[:\s-]+/i,
      /^(in this case|here|so),?\s+(you should say|you could say|i'd suggest)[:\s-]+/i,
      /^based on (this|the conversation|what was said)[^.]*\.\s*/i,
    ];

    let stripped = false;
    for (const pat of META_PREAMBLE_PATTERNS) {
      if (pat.test(cleaned)) {
        cleaned = cleaned.replace(pat, '').trim();
        stripped = true;
      }
    }

    // If output is wrapped in quotes (e.g. `"Hey, that's great..."`), unwrap them
    const quotedMatch = cleaned.match(/^["“]([^"”]+(?:[.!?][^"”]*)*)["”][\s.!]*$/);
    if (quotedMatch) {
      cleaned = quotedMatch[1].trim();
      stripped = true;
    }

    // If meta-text is followed by "Here's a suggested response: '<actual>'", grab the inner
    const inlineQuoteMatch = cleaned.match(/[:\-]\s*["“]([^"”]{10,}?)["”]\s*$/);
    if (!quotedMatch && inlineQuoteMatch && inlineQuoteMatch[1].length < cleaned.length * 0.9) {
      cleaned = inlineQuoteMatch[1].trim();
      stripped = true;
    }

    // Detect if the output STILL looks like commentary about the rep instead of
    // the rep's actual words. Signals: refers to "the rep", "the client" in 3rd person.
    const looksLikeCommentary = /\b(the (sales\s+)?rep|the client|the prospect)\b/i.test(cleaned);

    if (looksLikeCommentary || cleaned.length < 4) {
      console.warn(`[SuggestionEngine] ⚠️  Sanitizer detected unusable meta-commentary, falling back to deflection. Original: "${text.substring(0, 120)}"`);
      return "That's a great question — let me get back to you with the exact details on that.";
    }

    if (stripped) {
      console.log(`[SuggestionEngine] 🧹 Sanitized output: stripped meta-commentary`);
      console.log(`[SuggestionEngine]    Before: "${text.substring(0, 120)}${text.length > 120 ? '...' : ''}"`);
      console.log(`[SuggestionEngine]    After:  "${cleaned.substring(0, 120)}${cleaned.length > 120 ? '...' : ''}"`);
    }

    return cleaned;
  }

  /**
   * Override the system prompt used for AI suggestion generation.
   * Pass null/empty string to fall back to the built-in default.
   * Takes effect on the NEXT generate() call.
   */
  setSystemPrompt(prompt: string | null): void {
    const trimmed = prompt?.trim();
    this.systemPrompt = trimmed && trimmed.length > 0 ? trimmed : DEFAULT_SYSTEM_PROMPT;
    const isCustom = this.systemPrompt !== DEFAULT_SYSTEM_PROMPT;
    console.log(
      `[SuggestionEngine] System prompt: ${isCustom ? `custom (${this.systemPrompt.length} chars)` : 'default'}`
    );
  }

  // ─────────────────────────────────────────────────────────────
  // PUBLIC: Generate suggestion
  // ─────────────────────────────────────────────────────────────

  async generate(
    question: DetectedQuestion,
    transcript: TranscriptEntry[],
    callbacks: SuggestionCallbacks
  ): Promise<void> {
    this.cancel();

    const suggestionId = randomUUID();
    this.activeSuggestionId = suggestionId;
    this.abortController = new AbortController();

    // Build conversation context (last 40 entries)
    // Include speaker labels when available (e.g., from Deepgram diarization)
    // For Zoom Captions mode, speaker is always "other" so we just show the utterance
    // and let the AI analyze who is speaking from context
    const recentTranscript = transcript.slice(-40);
    const transcriptText = recentTranscript
      .map((e) => {
        // If we have meaningful speaker info (not generic "Participant"/"Unknown"), include it
        const hasRealSpeaker = e.speakerName &&
          !['Participant', 'Unknown', 'Speaker 1', 'Speaker 2'].includes(e.speakerName);
        if (hasRealSpeaker) {
          return `[${e.speaker === 'me' ? 'You (Sales Rep)' : e.speakerName}]: ${e.text}`;
        }
        // No speaker info — just send the utterance, AI will figure out who said it
        return `> ${e.text}`;
      })
      .join('\n');

    const startMs = Date.now();

    // ── Header block: Pipeline run starts
    const wordCount = question.text.split(/\s+/).filter(Boolean).length;
    const charCount = question.text.length;
    const mode = this.localVectorStore?.isReady()
      ? 'PDF (local FAISS)'
      : this.vectorStoreId
      ? 'PDF (cloud)'
      : 'TEXT';
    console.log('');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log(`🎯 [Pipeline] NEW SUGGESTION REQUEST  id=${suggestionId.slice(0, 8)}  mode=${mode}`);
    console.log(`   ❓ Question: "${question.text}"`);
    console.log(`   📏 ${wordCount} words / ${charCount} chars  category=${question.category}  conf=${question.confidence}`);
    console.log(`   📜 Transcript history: ${transcript.length} entries (using last ${recentTranscript.length})`);
    if (this.memory) {
      const memText = this.memory.getContextForAI();
      const memChars = memText.length;
      console.log(`   🧠 Memory context: ${memChars > 0 ? `${memChars} chars (deal card + summary)` : 'empty'}`);
    } else {
      console.log(`   🧠 Memory context: disabled`);
    }
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

    try {
      let fullText = '';
      let source: Suggestion['source'] = 'text';

      if (this.localVectorStore?.isReady() || this.vectorStoreId) {
        // ── PDF mode: Query Expansion → Vector Search → Rerank → Generate
        const result = await this.generateWithRAGPipeline(
          suggestionId,
          question.text,
          transcriptText,
          callbacks
        );
        fullText = result.text;
        source = result.source;
      } else {
        // ── Text mode: plain chat completions (with optional web fallback)
        const result = await this.generateWithTextKnowledge(
          suggestionId,
          question.text,
          transcriptText,
          callbacks
        );
        fullText = result.text;
        source = result.source;
      }

      if (fullText.includes('[NO_SUGGESTION]')) {
        const totalMs = Date.now() - startMs;
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        console.log(`⏭  [Pipeline] NO_SUGGESTION returned by LLM (${(totalMs / 1000).toFixed(2)}s) — skipping UI display`);
        console.log(`   Raw output: "${fullText.substring(0, 200)}${fullText.length > 200 ? '...' : ''}"`);
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        console.log('');
        return;
      }

      if (this.activeSuggestionId === suggestionId && fullText.length > 0) {
        const generationMs = Date.now() - startMs;
        // Strip meta-commentary the LLM might have leaked in despite the prompt
        const sanitized = this.sanitizeOutput(fullText);
        const respWords = sanitized.split(/\s+/).filter(Boolean).length;
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        console.log(`✅ [Pipeline] DONE  id=${suggestionId.slice(0, 8)}  source=${source}  total=${(generationMs / 1000).toFixed(2)}s`);
        console.log(`   💬 Response (${respWords} words / ${sanitized.length} chars):`);
        console.log(`      "${sanitized.replace(/\n/g, ' ')}"`);
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        console.log('');
        callbacks.onComplete({
          id: suggestionId,
          text: sanitized,
          isStreaming: false,
          triggeredBy: question.transcriptEntryId,
          status: 'active',
          category: question.category,
          createdAt: Date.now(),
          source,
          generationMs,
        });
      } else if (this.activeSuggestionId !== suggestionId) {
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        console.log(`🚫 [Pipeline] CANCELLED  id=${suggestionId.slice(0, 8)} (newer request superseded)`);
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        console.log('');
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        console.log(`🚫 [Pipeline] ABORTED  id=${suggestionId.slice(0, 8)}`);
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        console.log('');
        return;
      }
      console.error('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
      console.error(`❌ [Pipeline] FAILED  id=${suggestionId.slice(0, 8)}`);
      console.error(`   ${err instanceof Error ? err.message : String(err)}`);
      console.error('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
      console.error('');
      callbacks.onError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      if (this.activeSuggestionId === suggestionId) {
        this.activeSuggestionId = null;
        this.abortController = null;
      }
    }
  }

  // ─────────────────────────────────────────────────────────────
  // ─────────────────────────────────────────────────────────────
  // STEP 1: Query Expansion
  // Rewrites messy transcribed speech into a clean, specific search query
  // ─────────────────────────────────────────────────────────────

  private async expandQuery(
    rawTranscript: string,
    conversationContext: string
  ): Promise<string> {
    console.log('[SuggestionEngine] Rewriting query with conversation context...');
    const startMs = Date.now();

    // Pull deal card / rolling summary from memory if available — gives the rewriter
    // entity context (e.g. "discussedServices: SEO, Web Design, Branding") so it can
    // resolve pronouns like "the second one" → "SEO services".
    const memoryContext = this.memory?.getContextForAI() ?? '';

    // Trim transcript context to last ~6 exchanges to keep latency low (~600 chars)
    const recentExchanges = conversationContext.split('\n').slice(-12).join('\n');

    const prompt = `You rewrite a sales prospect's question into a precise search query for a product knowledge base.

CRITICAL RULES:
- If the question contains pronouns ("that", "it", "those", "the second one", "the other") or vague references, RESOLVE them using the conversation context and deal card.
- If the question is already self-contained and specific, just clean it up — don't add fluff.
- Output a SHORT query (max 15 words). NO quotes, NO explanation, NO labels.
- Use concrete nouns and product/service names from the context.

${memoryContext ? `CONTEXT FROM THIS CALL:\n${memoryContext}\n\n` : ''}RECENT EXCHANGES:
${recentExchanges || '(none yet)'}

PROSPECT'S LATEST QUESTION:
"${rawTranscript}"

REWRITTEN SEARCH QUERY:`;

    try {
      // Use gpt-5.4-nano for the rewrite — this is a small, deterministic
      // text-cleanup task (max 15 words out, temp 0) where nano matches mini
      // in quality but returns ~2× faster. Saves ~500ms of TTFT before the
      // user sees the first bullet.
      console.log(`[ModelDiag] expandQuery → OpenAI model="gpt-5.4-nano" maxTokens=40 temp=0`);
      const response = await this.openai.chat.completions.create({
        model: 'gpt-5.4-nano',
        max_completion_tokens: 40,
        temperature: 0,
        messages: [{ role: 'user', content: prompt }],
      });

      let expanded = response.choices[0]?.message?.content?.trim() ?? rawTranscript;
      // Strip surrounding quotes if the model added them
      expanded = expanded.replace(/^["']+|["']+$/g, '').trim();
      // Safety: if rewriter returned empty/garbage, fall back to raw text
      if (!expanded || expanded.length < 2) expanded = rawTranscript;

      const elapsed = Date.now() - startMs;
      console.log(`[SuggestionEngine] 🔁 Query rewrite (${elapsed}ms):`);
      console.log(`[SuggestionEngine]    Original: "${rawTranscript}"`);
      console.log(`[SuggestionEngine]    Rewritten: "${expanded}"`);
      return expanded;
    } catch (err: any) {
      console.warn(`[SuggestionEngine] Query rewrite failed (${err.message}) — using raw text`);
      return rawTranscript;
    }
  }

  // ─────────────────────────────────────────────────────────────
  // STEP 2: Vector Store Search
  // Searches the PDF vector store with the expanded query
  // Returns top 15 raw chunks
  // ─────────────────────────────────────────────────────────────

  private async searchVectorStore(
    query: string
  ): Promise<Array<{ text: string; source?: string }>> {
    // Try local FAISS index first (fast, ~65ms)
    if (this.localVectorStore?.isReady()) {
      console.log('[SuggestionEngine] Step 1/2: Searching local FAISS index...');
      const results = await this.localVectorStore.search(query, 3);
      const chunks = results.map(r => ({
        text: r.text,
        source: r.page ? `page ${r.page}` : undefined,
      }));
      console.log(`[SuggestionEngine] Found ${chunks.length} chunks from local index`);
      return chunks;
    }

    // Fallback to OpenAI cloud vector store (slow, ~2700ms)
    if (this.vectorStoreId) {
      console.log('[SuggestionEngine] Step 1/2: Searching cloud vector store (fallback)...');
      const results = await (this.openai.vectorStores as any).search(
        this.vectorStoreId!,
        {
          query,
          max_num_results: 3,
        }
      );

      const chunks = (results.data ?? []).map((r: any) => ({
        text: r.content?.map((c: any) => c.text ?? '').join(' ') ?? r.text ?? '',
        source: r.filename ?? r.file_id ?? undefined,
      })).filter((c: { text: string; source?: string }) => c.text.trim().length > 0);

      console.log(`[SuggestionEngine] Found ${chunks.length} chunks from cloud vector store`);
      return chunks;
    }

    return [];
  }

  // ─────────────────────────────────────────────────────────────
  // STEP 3: Reranking
  // GPT-4o-mini scores each chunk 1-10 for relevance
  // Returns top 5 most relevant chunks
  // ─────────────────────────────────────────────────────────────

  private async rerankChunks(
    chunks: Array<{ text: string; source?: string }>,
    originalQuery: string,
    expandedQuery: string
  ): Promise<RankedChunk[]> {
    if (chunks.length === 0) return [];
    if (chunks.length <= 3) {
      // Not enough chunks to bother reranking
      return chunks.map((c) => ({ ...c, score: 10 }));
    }

    console.log(`[SuggestionEngine] Step 3/3: Reranking ${chunks.length} chunks...`);

    const chunksText = chunks
      .map((c, i) => `[CHUNK ${i + 1}]:\n${c.text.slice(0, 500)}`)
      .join('\n\n---\n\n');

    const prompt = `You are a relevance scoring engine for a sales AI assistant.

Score each chunk 1-10 based on how useful it would be for answering the client's question.
10 = directly answers the question with specific details
1 = completely irrelevant

CLIENT ASKED: "${originalQuery}"
SEARCH QUERY: "${expandedQuery}"

CHUNKS TO SCORE:
${chunksText}

Respond with ONLY a JSON array of scores in order, like: [8, 3, 9, 2, 7, 1, 6, 4, 5, 3, 8, 2, 1, 7, 6]
No explanation, just the array.`;

    try {
      console.log(`[ModelDiag] rerankChunks → OpenAI model="gpt-5.4-mini" maxTokens=100 temp=0`);
      const response = await this.openai.chat.completions.create({
        model: 'gpt-5.4-mini',
        max_completion_tokens: 100,
        temperature: 0,
        messages: [{ role: 'user', content: prompt }],
      });

      const content = response.choices[0]?.message?.content?.trim() ?? '[]';
      // Extract JSON array from response
      const match = content.match(/\[[\d,\s]+\]/);
      const scores: number[] = match ? JSON.parse(match[0]) : [];

      // Pair chunks with scores and sort descending
      const ranked: RankedChunk[] = chunks.map((c, i) => ({
        ...c,
        score: scores[i] ?? 5,
      }));

      ranked.sort((a, b) => b.score - a.score);

      const top5 = ranked.slice(0, 3); // Reduced from 5 → less context = faster generation
      console.log(`[SuggestionEngine] Top 3 chunk scores: ${top5.map((c) => c.score).join(', ')}`);
      return top5;
    } catch (err) {
      console.warn('[SuggestionEngine] Reranking failed, using raw order:', err);
      return chunks.slice(0, 5).map((c) => ({ ...c, score: 5 }));
    }
  }

  // ─────────────────────────────────────────────────────────────
  // Full RAG Pipeline: Expand → Search → Rerank → Generate
  // ─────────────────────────────────────────────────────────────

  private async generateWithRAGPipeline(
    suggestionId: string,
    rawQuery: string,
    conversationContext: string,
    callbacks: SuggestionCallbacks
  ): Promise<{ text: string; source: Suggestion['source'] }> {
    console.log('[SuggestionEngine] RAG pipeline: Rewrite → Search (top 3) → Generate');

    // Step 0: Rewrite raw question into a focused search query using conversation context.
    // Resolves pronouns ("the second one", "that", "it") into concrete entity references.
    // Always runs — keeps stress-test and production pipelines identical so what we
    // measure here matches what reps experience live.
    const rewriteStart = Date.now();
    let searchQuery = rawQuery;
    try {
      searchQuery = await this.expandQuery(rawQuery, conversationContext);
    } catch (err) {
      console.warn('[SuggestionEngine] Query rewrite failed, using raw text:', err);
    }
    const rewriteMs = Date.now() - rewriteStart;
    console.log(`[SuggestionEngine] ⏱ Step 0 (Query Rewrite): ${(rewriteMs / 1000).toFixed(2)}s`);
    if (this.activeSuggestionId !== suggestionId) return { text: '', source: 'pdf' };

    // Step 1: Search vector store with the rewritten query
    const step1Start = Date.now();
    let chunks: Array<{ text: string; source?: string }> = [];
    try {
      chunks = await this.searchVectorStore(searchQuery);
    } catch (err) {
      console.warn('[SuggestionEngine] Vector search failed:', err);
      // Only fall back to Assistants API if a cloud vector store is actually configured.
      // Otherwise we'd send vector_store_ids: [null] and OpenAI rejects with 400.
      if (this.vectorStoreId) {
        console.log('[SuggestionEngine] Falling back to Assistants API (cloud vector store configured)');
        const text = await this.generateWithAssistantsAPI(suggestionId, rawQuery, conversationContext, callbacks);
        return { text, source: 'pdf' };
      }
      console.warn('[SuggestionEngine] No cloud vector store configured — degrading to no-chunk generation');
      chunks = [];
    }
    const step1Ms = Date.now() - step1Start;
    console.log(`[SuggestionEngine] ⏱ Step 1 (Vector Search): ${(step1Ms / 1000).toFixed(2)}s — ${chunks.length} chunks`);
    if (this.activeSuggestionId !== suggestionId) return { text: '', source: 'pdf' };

    // Detail-log each retrieved chunk so we can see what's being fed to the AI
    if (chunks.length > 0) {
      console.log(`[SuggestionEngine] 📚 Retrieved chunks:`);
      chunks.forEach((c, i) => {
        const preview = c.text.replace(/\s+/g, ' ').substring(0, 120);
        const src = c.source ? ` [${c.source}]` : '';
        console.log(`[SuggestionEngine]    ${i + 1}.${src} "${preview}${c.text.length > 120 ? '...' : ''}"`);
      });
    } else {
      console.log(`[SuggestionEngine] ⚠️  No chunks returned by vector search`);
    }

    // Convert to RankedChunk format (score = 5 as default, no reranking)
    const topChunks: RankedChunk[] = chunks.map((c) => ({ ...c, score: 5 }));

    // Check if we got any chunks — if empty, try web search
    if (topChunks.length === 0 && this.webSearch.enabled && this.webSearch.tavilyApiKey) {
      console.log('[SuggestionEngine] 🌐 No PDF chunks — falling back to Tavily web search');
      const text = await this.generateWithWebSearch(suggestionId, rawQuery, conversationContext, rawQuery, callbacks);
      return { text, source: 'web' };
    }

    // Step 2: Generate suggestion with top chunks as context
    const step2Start = Date.now();
    const text = await this.generateWithChunkContext(
      suggestionId,
      rawQuery,
      conversationContext,
      topChunks,
      callbacks
    );
    const step2Ms = Date.now() - step2Start;
    const totalRagMs = rewriteMs + step1Ms + step2Ms;
    console.log(`[SuggestionEngine] ⏱ Step 2 (AI Generation): ${(step2Ms / 1000).toFixed(2)}s`);
    console.log(`[SuggestionEngine] 📊 RAG Breakdown: Rewrite=${(rewriteMs / 1000).toFixed(2)}s | Search=${(step1Ms / 1000).toFixed(2)}s | Generate=${(step2Ms / 1000).toFixed(2)}s | Subtotal=${(totalRagMs / 1000).toFixed(2)}s`);
    return { text, source: 'pdf' };
  }

  // ─────────────────────────────────────────────────────────────
  // STEP 4: Generation with grounded context
  // Uses the top reranked chunks as knowledge context
  // ─────────────────────────────────────────────────────────────

  private async generateWithChunkContext(
    suggestionId: string,
    rawQuery: string,
    conversationContext: string,
    rankedChunks: RankedChunk[],
    callbacks: SuggestionCallbacks
  ): Promise<string> {
    console.log(`[SuggestionEngine] Step 2/2: Generating with ${rankedChunks.length} grounded chunks`);

    // Trim chunks to max 800 chars each to reduce prompt size and speed up generation
    const knowledgeContext = rankedChunks.length > 0
      ? rankedChunks.map((c, i) => `[${i + 1}] ${c.text.slice(0, 800)}`).join('\n\n')
      : 'No relevant product knowledge found.';

    // In-memory deal card + rolling summary (resolves follow-up questions)
    const memoryContext = this.memory?.getContextForAI() ?? '';

    const systemPrompt = `${this.systemPrompt}

KNOWLEDGE:
${knowledgeContext}${memoryContext ? `\n\n${memoryContext}` : ''}${BULLET_FORMAT_OVERRIDE}`;

    // Trim conversation context to last 500 chars to reduce prompt size
    const trimmedContext = conversationContext.length > 500
      ? '...' + conversationContext.slice(-500)
      : conversationContext;
    const userMessage = `CONTEXT:\n${trimmedContext}\n\nCLIENT: "${rawQuery}"\n\nReply as 3–5 fact-style notes the rep glances at — not as speech. Each bullet starts with "• " and leads with the fact (number, term, name). NO "we / our / happy to / you'll / I'd". Max 8 words per bullet. Notes only:`;

    const { stream } = await this.streamCompletion(
      [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userMessage },
      ],
      // Bullets need slightly more headroom than prose to fit 4–5 lines
      // including the "• " prefix on each line.
      { maxTokens: 110, signal: this.abortController!.signal }
    );

    let fullText = '';
    for await (const chunk of stream) {
      if (this.activeSuggestionId !== suggestionId) break;
      const delta = (chunk as any).choices[0]?.delta?.content;
      if (delta) {
        fullText += delta;
        callbacks.onStream({ id: suggestionId, text: delta });
      }
    }

    return fullText;
  }

  // ─────────────────────────────────────────────────────────────
  // Fallback: Assistants API (used if vector search fails)
  // ─────────────────────────────────────────────────────────────

  private async generateWithAssistantsAPI(
    suggestionId: string,
    rawQuery: string,
    conversationContext: string,
    callbacks: SuggestionCallbacks
  ): Promise<string> {
    console.log('[SuggestionEngine] Fallback: Assistants API with file_search');

    if (!this.assistantId) {
      console.log(`[ModelDiag] generateWithAssistantsAPI → OpenAI Assistant model="gpt-5.4-mini"`);
      const assistant = await this.openai.beta.assistants.create({
        name: 'Echo IQ Sales Assistant',
        instructions: this.systemPrompt,
        model: 'gpt-5.4-mini',
        tools: [{ type: 'file_search' }],
        tool_resources: {
          file_search: { vector_store_ids: [this.vectorStoreId!] },
        },
      });
      this.assistantId = assistant.id;
      console.log(`[SuggestionEngine] Created assistant: ${this.assistantId}`);
    }

    const userMessage = `CONVERSATION:\n${conversationContext}\n\nCLIENT JUST SAID: "${rawQuery}"\n\nSuggest what I should say next:`;
    const thread = await this.openai.beta.threads.create();

    await this.openai.beta.threads.messages.create(thread.id, {
      role: 'user',
      content: userMessage,
    });

    let fullText = '';
    const stream = this.openai.beta.threads.runs.stream(thread.id, {
      assistant_id: this.assistantId!,
      max_completion_tokens: 300,
      temperature: 0.3,
    });

    for await (const event of stream) {
      if (this.activeSuggestionId !== suggestionId) break;
      if (event.event === 'thread.message.delta') {
        const delta = event.data.delta.content?.[0];
        if (delta?.type === 'text' && delta.text?.value) {
          const cleanText = delta.text.value.replace(/【[^】]*】/g, '');
          if (cleanText) {
            fullText += cleanText;
            callbacks.onStream({ id: suggestionId, text: cleanText });
          }
        }
      }
    }

    this.openai.beta.threads.del(thread.id).catch(() => {});
    return fullText;
  }

  // ─────────────────────────────────────────────────────────────
  // Text mode (no PDF uploaded)
  // ─────────────────────────────────────────────────────────────

  private async generateWithTextKnowledge(
    suggestionId: string,
    rawQuery: string,
    conversationContext: string,
    callbacks: SuggestionCallbacks
  ): Promise<{ text: string; source: Suggestion['source'] }> {
    // If no product knowledge at all and web search is enabled, go straight to web
    if (!this.productKnowledge && this.webSearch.enabled && this.webSearch.tavilyApiKey) {
      console.log('[SuggestionEngine] No product knowledge — using web search');
      const text = await this.generateWithWebSearch(suggestionId, rawQuery, conversationContext, rawQuery, callbacks);
      return { text, source: 'web' };
    }

    console.log('[SuggestionEngine] Text mode (no PDF)');

    const memoryContext = this.memory?.getContextForAI() ?? '';
    const hasKnowledge = !!this.productKnowledge && this.productKnowledge.trim().length > 0;

    // CRITICAL: When no product knowledge is configured, the AI MUST NOT invent
    // services, capabilities, prices, or company facts. Force it into a strict
    // "no-fabrication" mode where the only acceptable answer to any question
    // about specifics is the canned "let me get back to you" deflection.
    const knowledgeBlock = hasKnowledge
      ? `\n\nPRODUCT KNOWLEDGE:\n${this.productKnowledge}`
      : `

==========================================================
🚫 NO PRODUCT KNOWLEDGE LOADED — STRICT NO-FABRICATION MODE
==========================================================
You DO NOT know what services, products, prices, capabilities, technologies,
team sizes, case studies, or features this company has. ALL of it is unknown.

ABSOLUTE RULES (no exceptions):
- NEVER mention any specific service name (e.g. "cloud migration", "SEO",
  "web development", "cybersecurity", "data analytics", "prototyping", etc.)
- NEVER name a technology, framework, platform, or tool
- NEVER quote a price, timeline, team size, or success metric
- NEVER claim "we offer X", "we specialize in X", "we have worked with X",
  "our service does X", or anything similar
- NEVER make up case studies or client examples

WHAT YOU CAN DO:
- Greet warmly ("Hey, good to meet you")
- Acknowledge what the client said and ask one clarifying question back
- Discover their need ("Tell me more about what you're trying to achieve")
- Confirm you'll get back with details

IF THE CLIENT ASKS ANY QUESTION ABOUT SERVICES, PRICING, CAPABILITIES, OR
SPECIFICS, your ONLY acceptable response is:
  "That's a great question — let me get back to you with the exact details on that."

You may rephrase that line slightly but must NOT add specifics. Stay generic.
==========================================================`;

    const systemPrompt = this.systemPrompt + knowledgeBlock + (memoryContext ? `\n\n${memoryContext}` : '') + BULLET_FORMAT_OVERRIDE;

    const userMessage = `CONVERSATION:\n${conversationContext}\n\nCLIENT JUST SAID: "${rawQuery}"\n\nSuggest 3–5 fact-style notes the rep glances at — not as speech. Each bullet starts with "• " and leads with the fact (number, term, name). NO "we / our / happy to / you'll / I'd". Max 8 words per bullet. Notes only:`;

    const { stream } = await this.streamCompletion(
      [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userMessage },
      ],
      { maxTokens: 120, signal: this.abortController!.signal }
    );

    let fullText = '';
    for await (const chunk of stream) {
      if (this.activeSuggestionId !== suggestionId) break;
      const delta = (chunk as any).choices[0]?.delta?.content;
      if (delta) {
        fullText += delta;
        callbacks.onStream({ id: suggestionId, text: delta });
      }
    }

    return { text: fullText, source: 'text' };
  }

  // ─────────────────────────────────────────────────────────────
  // Web Search Fallback — Tavily → GPT-4o-mini
  // Used when PDF has no relevant chunks OR no knowledge loaded
  // ─────────────────────────────────────────────────────────────

  private async generateWithWebSearch(
    suggestionId: string,
    rawQuery: string,
    conversationContext: string,
    searchQuery: string,
    callbacks: SuggestionCallbacks
  ): Promise<string> {
    console.log('[SuggestionEngine] Web search fallback via Tavily');

    let webContext = '';
    try {
      const tavily = new TavilySearch(this.webSearch.tavilyApiKey!);
      const response = await tavily.search(searchQuery);
      webContext = TavilySearch.formatContext(response);
      console.log(`[SuggestionEngine] Tavily context: ${webContext.length} chars`);
    } catch (err) {
      console.warn('[SuggestionEngine] Tavily search failed, generating without web context:', err);
      // Fall through — generate without web context rather than breaking the flow
    }

    if (this.activeSuggestionId !== suggestionId) return '';

    const memoryContext = this.memory?.getContextForAI() ?? '';

    const systemPrompt = `${this.systemPrompt}

${webContext
  ? `WEB SEARCH RESULTS (use these to answer the client's question accurately):
${webContext}`
  : 'No additional knowledge available — give general best-practice sales responses.'}${memoryContext ? `\n\n${memoryContext}` : ''}${BULLET_FORMAT_OVERRIDE}`;

    const userMessage = `CONVERSATION:\n${conversationContext}\n\nCLIENT JUST SAID: "${rawQuery}"\n\nSuggest 3–5 fact-style notes the rep glances at — not as speech. Each bullet starts with "• " and leads with the fact (number, term, name). NO "we / our / happy to / you'll / I'd". Max 8 words per bullet. Notes only:`;

    const { stream } = await this.streamCompletion(
      [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userMessage },
      ],
      { maxTokens: 120, signal: this.abortController!.signal }
    );

    let fullText = '';
    for await (const chunk of stream) {
      if (this.activeSuggestionId !== suggestionId) break;
      const delta = (chunk as any).choices[0]?.delta?.content;
      if (delta) {
        fullText += delta;
        callbacks.onStream({ id: suggestionId, text: delta });
      }
    }

    return fullText;
  }

  // ─────────────────────────────────────────────────────────────
  // Lifecycle
  // ─────────────────────────────────────────────────────────────

  cancel(): void {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    this.activeSuggestionId = null;
  }

  async regenerate(
    question: DetectedQuestion,
    transcript: TranscriptEntry[],
    callbacks: SuggestionCallbacks
  ): Promise<void> {
    await this.generate(question, transcript, callbacks);
  }

  private async cleanupAssistant(): Promise<void> {
    if (this.assistantId) {
      try {
        await this.openai.beta.assistants.del(this.assistantId);
        console.log(`[SuggestionEngine] Deleted assistant: ${this.assistantId}`);
      } catch {
        // ignore
      }
      this.assistantId = null;
    }
  }

  async destroy(): Promise<void> {
    this.cancel();
    await this.cleanupAssistant();
  }
}
