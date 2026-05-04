/**
 * ConversationMemory — IN-MEMORY ONLY per-call summary + deal card
 *
 * Why this exists:
 *   Sales calls run 20-60 minutes. The AI suggestion engine only sees the last
 *   ~500 chars of conversation, which kills follow-up questions like
 *   "tell me more about the second one" — the AI has no idea what "the second one" is.
 *
 *   This service maintains a rolling summary + a structured deal card while the
 *   call is in progress. Both are injected into every AI prompt so the AI
 *   always has cross-utterance context.
 *
 * Persistence:
 *   NONE. Pure RAM. When the call ends or the app closes, everything is wiped.
 *   No disk writes, no electron-store, no PII left behind.
 *
 * Flow:
 *   - Every utterance (rep + client) → addUtterance()
 *   - Every 5 client utterances → background updateDealCard()  (gpt-5.4-mini)
 *   - Every 10 client utterances → background updateRollingSummary() (gpt-5.4-mini)
 *   - Each AI suggestion call → suggestionEngine reads getContextForAI()
 *   - Call ends → reset()
 */

import OpenAI from 'openai';
import { EventEmitter } from 'events';
import type { DealCard } from '../../src/types';

interface UtteranceRecord {
  speaker: 'me' | 'other';
  text: string;
  timestamp: number;
}

const DEAL_CARD_UPDATE_INTERVAL = 5; // every N client utterances
const SUMMARY_UPDATE_INTERVAL = 2;   // every N client utterances
const MAX_BUFFER_BEFORE_SUMMARIZE = 25; // safety cap — keep memory bounded

export class ConversationMemory extends EventEmitter {
  private openai: OpenAI | null = null;
  private rollingSummary: string = '';
  private dealCard: DealCard = this.emptyCard();
  private buffer: UtteranceRecord[] = [];
  private clientTurnCount: number = 0;
  private summaryUpdateInFlight: boolean = false;
  private dealCardUpdateInFlight: boolean = false;

  constructor(openaiApiKey: string | null) {
    super();
    if (openaiApiKey && openaiApiKey !== 'sk-placeholder-no-openai-key') {
      this.openai = new OpenAI({ apiKey: openaiApiKey });
    }
  }

  // ─── Public API ──────────────────────────────────────────────

  /** Add a single utterance (rep or client). Triggers async background updates. */
  addUtterance(speaker: 'me' | 'other', text: string): void {
    const trimmed = text.trim();
    if (!trimmed) return;

    this.buffer.push({ speaker, text: trimmed, timestamp: Date.now() });
    console.log(`[ConversationMemory] +utterance ${speaker} (buffer=${this.buffer.length}, clientTurns=${this.clientTurnCount}${speaker === 'other' ? '→' + (this.clientTurnCount + 1) : ''})`);

    // Only count client turns toward update cadence — the rep's speech
    // doesn't introduce new entities; client questions do.
    if (speaker === 'other') {
      this.clientTurnCount++;

      if (this.clientTurnCount % DEAL_CARD_UPDATE_INTERVAL === 0) {
        console.log(`[ConversationMemory] ⚡ Triggering deal card update (every ${DEAL_CARD_UPDATE_INTERVAL} client turns, current=${this.clientTurnCount})`);
        // Fire-and-forget background update — don't block the call.
        this.updateDealCard().catch((err) =>
          console.warn('[ConversationMemory] Deal card update failed:', err.message)
        );
      }

      if (this.clientTurnCount % SUMMARY_UPDATE_INTERVAL === 0) {
        console.log(`[ConversationMemory] ⚡ Triggering summary update (every ${SUMMARY_UPDATE_INTERVAL} client turns, current=${this.clientTurnCount})`);
        this.updateRollingSummary().catch((err) =>
          console.warn('[ConversationMemory] Summary update failed:', err.message)
        );
      }
    }
  }

  /** Returns the formatted context block to inject into AI prompts. */
  getContextForAI(): string {
    const parts: string[] = [];

    if (this.hasAnyDealInfo()) {
      parts.push(`[DEAL CARD]\n${this.formatDealCard()}`);
    }

    if (this.rollingSummary) {
      parts.push(`[CONVERSATION SUMMARY SO FAR]\n${this.rollingSummary}`);
    }

    return parts.join('\n\n');
  }

  /** Returns the current deal card snapshot (for UI display). */
  getDealCard(): DealCard {
    return { ...this.dealCard };
  }

  /** Wipe all in-memory state. Called on call start, call end, and app quit. */
  reset(): void {
    this.rollingSummary = '';
    this.dealCard = this.emptyCard();
    this.buffer = [];
    this.clientTurnCount = 0;
    this.summaryUpdateInFlight = false;
    this.dealCardUpdateInFlight = false;
    this.emit('deal-card-updated', this.getDealCard());
    console.log('[ConversationMemory] Reset — all memory wiped');
  }

  // ─── Background updates ─────────────────────────────────────

  private async updateDealCard(): Promise<void> {
    if (!this.openai) return;
    if (this.dealCardUpdateInFlight) return;
    if (this.buffer.length === 0) return;
    this.dealCardUpdateInFlight = true;

    const startMs = Date.now();
    console.log(`[ConversationMemory] 🃏 Deal card update STARTED  (turn=${this.clientTurnCount}, buffer=${this.buffer.length})`);

    try {
      const conversationText = this.formatBuffer(this.buffer);
      const currentCardJson = JSON.stringify(this.dealCard, null, 2);

      const prompt = `You are extracting structured deal info from a live sales call.

CURRENT DEAL CARD (update these fields based on the new conversation):
${currentCardJson}

CONVERSATION SO FAR (lines starting with "REP:" are the sales rep, "CLIENT:" are the prospect):
${conversationText}

INSTRUCTIONS:
- Output ONLY valid JSON matching the DealCard schema below
- Add to arrays — do NOT remove existing items unless clearly contradicted
- Leave fields empty/null if not yet mentioned
- Be concise — short phrases, not full sentences

CRITICAL FIELD RULES — read carefully:
- "discussedServices" = ONLY services the REP explicitly confirmed offering ("we offer X", "we do X", "we provide X", "we offer prototyping"). Do NOT include things the CLIENT asked about that the rep did not yet confirm.
- "interestedIn" = topics/services the CLIENT asked about or expressed interest in.
- "painPoints" = real problems the CLIENT mentioned ("our website is slow", "we have no-shows"). NOT service requests like "need waste reduction strategy".
- "objectionsRaised" = concerns/hesitations the client expressed about price, timing, fit, etc. NOT just questions about scope.
- "nextSteps" = concrete actions agreed on ("send proposal", "schedule demo"). NOT vague intentions.

SCHEMA:
{
  "company": string | null,
  "industry": string | null,
  "decisionMaker": string | null,
  "budget": string | null,
  "painPoints": string[],
  "discussedServices": string[],
  "objectionsRaised": string[],
  "interestedIn": string[],
  "nextSteps": string[]
}

Output the updated DealCard JSON now (no markdown, no explanation):`;

      const response = await this.openai.chat.completions.create({
        model: 'gpt-5.4-mini',
        max_completion_tokens: 400,
        temperature: 0,
        messages: [{ role: 'user', content: prompt }],
      });

      const content = response.choices[0]?.message?.content?.trim() ?? '';
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        console.warn('[ConversationMemory] Deal card update — no JSON in response');
        return;
      }

      const parsed = JSON.parse(jsonMatch[0]);
      this.dealCard = {
        company: parsed.company ?? this.dealCard.company,
        industry: parsed.industry ?? this.dealCard.industry,
        decisionMaker: parsed.decisionMaker ?? this.dealCard.decisionMaker,
        budget: parsed.budget ?? this.dealCard.budget,
        painPoints: Array.isArray(parsed.painPoints) ? parsed.painPoints : this.dealCard.painPoints,
        discussedServices: Array.isArray(parsed.discussedServices)
          ? parsed.discussedServices
          : this.dealCard.discussedServices,
        objectionsRaised: Array.isArray(parsed.objectionsRaised)
          ? parsed.objectionsRaised
          : this.dealCard.objectionsRaised,
        interestedIn: Array.isArray(parsed.interestedIn)
          ? parsed.interestedIn
          : this.dealCard.interestedIn,
        nextSteps: Array.isArray(parsed.nextSteps) ? parsed.nextSteps : this.dealCard.nextSteps,
        lastUpdatedAt: Date.now(),
      };

      const elapsed = Date.now() - startMs;
      console.log(
        `[ConversationMemory] ✓ Deal card updated (${(elapsed / 1000).toFixed(2)}s):`
      );
      console.log(`[ConversationMemory]    company=${this.dealCard.company || '∅'} | industry=${this.dealCard.industry || '∅'}`);
      console.log(`[ConversationMemory]    services=[${this.dealCard.discussedServices.join(', ') || '∅'}]`);
      console.log(`[ConversationMemory]    painPoints=[${this.dealCard.painPoints.join('; ') || '∅'}]`);
      console.log(`[ConversationMemory]    objections=[${this.dealCard.objectionsRaised.join('; ') || '∅'}]`);
      console.log(`[ConversationMemory]    interestedIn=[${this.dealCard.interestedIn.join('; ') || '∅'}]`);
      this.emit('deal-card-updated', this.getDealCard());
    } catch (err: any) {
      const elapsed = Date.now() - startMs;
      console.warn(`[ConversationMemory] ✗ Deal card update failed (${(elapsed / 1000).toFixed(2)}s): ${err.message}`);
    } finally {
      this.dealCardUpdateInFlight = false;
    }
  }

  private async updateRollingSummary(): Promise<void> {
    if (!this.openai) return;
    if (this.summaryUpdateInFlight) return;
    if (this.buffer.length === 0) return;
    this.summaryUpdateInFlight = true;

    const startMs = Date.now();
    console.log(`[ConversationMemory] 📝 Rolling summary update STARTED  (turn=${this.clientTurnCount}, buffer=${this.buffer.length}, prevSummary=${this.rollingSummary.length}c)`);

    try {
      const conversationText = this.formatBuffer(this.buffer);
      const previousSummary = this.rollingSummary || '(none yet)';

      const prompt = `You are maintaining a running summary of a live sales call.

PREVIOUS SUMMARY:
${previousSummary}

NEW CONVERSATION SINCE LAST SUMMARY:
${conversationText}

Write an updated summary (max 250 words, plain prose) that captures:
- What the client is looking for
- What the rep has explained / proposed
- Any objections, concerns, or open questions
- Decisions or next steps mentioned

The summary will be injected into the AI assistant's prompt so it can answer follow-up questions correctly. Be specific about names, numbers, services discussed.

Output only the summary text — no headings, no markdown:`;

      const response = await this.openai.chat.completions.create({
        model: 'gpt-5.4-mini',
        max_completion_tokens: 400,
        temperature: 0.2,
        messages: [{ role: 'user', content: prompt }],
      });

      const summary = response.choices[0]?.message?.content?.trim();
      if (summary) {
        this.rollingSummary = summary;

        // Keep buffer bounded — once summarized, drop everything except last 10 utterances
        if (this.buffer.length > MAX_BUFFER_BEFORE_SUMMARIZE) {
          this.buffer = this.buffer.slice(-10);
        }

        const elapsed = Date.now() - startMs;
        const preview = summary.replace(/\s+/g, ' ').substring(0, 200);
        console.log(
          `[ConversationMemory] ✓ Summary updated (${(elapsed / 1000).toFixed(2)}s, ${summary.length} chars, buffer=${this.buffer.length}):`
        );
        console.log(`[ConversationMemory]    "${preview}${summary.length > 200 ? '...' : ''}"`);
      }
    } catch (err: any) {
      const elapsed = Date.now() - startMs;
      console.warn(`[ConversationMemory] ✗ Summary update failed (${(elapsed / 1000).toFixed(2)}s): ${err.message}`);
    } finally {
      this.summaryUpdateInFlight = false;
    }
  }

  // ─── Helpers ────────────────────────────────────────────────

  private emptyCard(): DealCard {
    return {
      painPoints: [],
      discussedServices: [],
      objectionsRaised: [],
      interestedIn: [],
      nextSteps: [],
      lastUpdatedAt: Date.now(),
    };
  }

  private hasAnyDealInfo(): boolean {
    const c = this.dealCard;
    return Boolean(
      c.company ||
        c.industry ||
        c.decisionMaker ||
        c.budget ||
        c.painPoints.length > 0 ||
        c.discussedServices.length > 0 ||
        c.objectionsRaised.length > 0 ||
        c.interestedIn.length > 0 ||
        c.nextSteps.length > 0
    );
  }

  private formatDealCard(): string {
    const c = this.dealCard;
    const lines: string[] = [];
    if (c.company) lines.push(`Company: ${c.company}`);
    if (c.industry) lines.push(`Industry: ${c.industry}`);
    if (c.decisionMaker) lines.push(`Decision Maker: ${c.decisionMaker}`);
    if (c.budget) lines.push(`Budget: ${c.budget}`);
    if (c.painPoints.length) lines.push(`Pain Points: ${c.painPoints.join('; ')}`);
    if (c.discussedServices.length)
      lines.push(`Services Already Discussed: ${c.discussedServices.join('; ')}`);
    if (c.interestedIn.length) lines.push(`Interested In: ${c.interestedIn.join('; ')}`);
    if (c.objectionsRaised.length) lines.push(`Objections: ${c.objectionsRaised.join('; ')}`);
    if (c.nextSteps.length) lines.push(`Next Steps: ${c.nextSteps.join('; ')}`);
    return lines.join('\n');
  }

  private formatBuffer(buf: UtteranceRecord[]): string {
    return buf
      .map((u) => `${u.speaker === 'me' ? 'REP' : 'CLIENT'}: ${u.text}`)
      .join('\n');
  }
}
