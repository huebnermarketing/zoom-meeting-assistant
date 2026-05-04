/**
 * QuestionDetector — Detect when the client is asking something actionable
 *
 * Two-stage pipeline:
 *   Stage 1: Fast regex/keyword heuristics (~0ms, no API call)
 *   Stage 2: GPT-4o-mini classification for ambiguous cases (~200ms)
 *
 * Only triggers the suggestion engine when a real question/objection is detected.
 * This avoids burning API calls on every transcript chunk.
 */

import OpenAI from 'openai';
import type { TranscriptEntry, DetectedQuestion, SuggestionCategory } from '../../src/types';

type Sensitivity = 'low' | 'medium' | 'high';

// ─── Heuristic patterns ──────────────────────────────────────────

const QUESTION_ENDINGS = /\?$/;

const QUESTION_STARTERS = [
  /^(what|how|why|when|where|who|which|can you|could you|do you|does|is there|are there|will you|would you)/i,
  /^(tell me|explain|show me|walk me through|help me understand)/i,
];

const OBJECTION_PATTERNS = [
  /too (expensive|costly|pricey|much)/i,
  /not sure (if|about|whether)/i,
  /we (already|currently) (use|have|are using)/i,
  /competitor|alternative/i,
  /timeline|deadline|how long/i,
  /concerned (about|with|that)/i,
  /what('s| is) the (cost|price|pricing)/i,
  /budget|roi|return on investment/i,
  /can('t| not) (afford|justify|see)/i,
  /need to (think|discuss|talk|check)/i,
  /what makes you (different|better|unique)/i,
  /contract|commitment|lock.?in/i,
  /integration|integrate|compatible/i,
  /support|SLA|uptime|reliability/i,
  /security|compliance|GDPR|SOC/i,
  /migration|switching cost|onboarding/i,
];

const CLOSING_SIGNALS = [
  /next step/i,
  /how do we (get started|proceed|move forward)/i,
  /sign.?up|get started|trial/i,
  /implementation|rollout|deployment/i,
  /when can we/i,
];

// ─── Sensitivity thresholds ──────────────────────────────────────

const THRESHOLDS: Record<Sensitivity, { heuristicMin: number; llmMin: number }> = {
  low:    { heuristicMin: 0.7, llmMin: 0.8 },
  medium: { heuristicMin: 0.4, llmMin: 0.6 },
  high:   { heuristicMin: 0.2, llmMin: 0.4 },
};

export class QuestionDetector {
  private openai: OpenAI;
  private sensitivity: Sensitivity;

  constructor(apiKey: string, sensitivity: Sensitivity = 'medium') {
    this.openai = new OpenAI({ apiKey });
    this.sensitivity = sensitivity;
  }

  setSensitivity(s: Sensitivity): void {
    this.sensitivity = s;
  }

  /**
   * Analyze a transcript entry — returns a DetectedQuestion if actionable,
   * or null if it's just a statement.
   */
  async detect(
    entry: TranscriptEntry,
    recentContext: TranscriptEntry[] = []
  ): Promise<DetectedQuestion | null> {
    const text = entry.text.trim();
    if (text.length < 5) return null; // Too short to be meaningful

    // ── Stage 1: Heuristics ────────────────────────────────────
    const heuristic = this.heuristicScore(text);

    if (heuristic.confidence >= THRESHOLDS[this.sensitivity].heuristicMin) {
      return {
        transcriptEntryId: entry.id,
        text,
        category: heuristic.category,
        confidence: heuristic.confidence,
      };
    }

    // ── Stage 2: LLM classification (ambiguous cases only) ─────
    // Skip LLM if heuristic confidence is very low (clearly not a question)
    if (heuristic.confidence < 0.1) return null;

    try {
      const llmResult = await this.llmClassify(text, recentContext);

      if (llmResult && llmResult.confidence >= THRESHOLDS[this.sensitivity].llmMin) {
        return {
          transcriptEntryId: entry.id,
          text,
          category: llmResult.category,
          confidence: llmResult.confidence,
        };
      }
    } catch (err) {
      console.error('[QuestionDetector] LLM classification failed:', err);
      // Fall back to heuristic-only — don't block on API failure
    }

    return null;
  }

  /**
   * Fast heuristic scoring — no API call, runs in <1ms
   */
  private heuristicScore(text: string): { confidence: number; category: SuggestionCategory } {
    let confidence = 0;
    let category: SuggestionCategory = 'general';

    // Direct question mark
    if (QUESTION_ENDINGS.test(text)) {
      confidence += 0.5;
      category = 'question_response';
    }

    // Question starter words
    for (const pattern of QUESTION_STARTERS) {
      if (pattern.test(text)) {
        confidence += 0.3;
        category = 'question_response';
        break;
      }
    }

    // Objection patterns
    for (const pattern of OBJECTION_PATTERNS) {
      if (pattern.test(text)) {
        confidence += 0.4;
        // Categorize the objection
        if (/cost|price|expensive|budget|afford|roi/i.test(text)) {
          category = 'pricing_inquiry';
        } else if (/integrat|compat|migration/i.test(text)) {
          category = 'feature_question';
        } else {
          category = 'objection_handling';
        }
        break;
      }
    }

    // Closing signals
    for (const pattern of CLOSING_SIGNALS) {
      if (pattern.test(text)) {
        confidence += 0.6;
        category = 'closing_opportunity';
        break;
      }
    }

    return { confidence: Math.min(1, confidence), category };
  }

  /**
   * GPT-4o-mini classification for ambiguous cases.
   * Fast and cheap — ~200ms, ~$0.0001 per call.
   */
  private async llmClassify(
    text: string,
    context: TranscriptEntry[]
  ): Promise<{ category: SuggestionCategory; confidence: number } | null> {
    const contextText = context
      .slice(-3)
      .map((e) => `${e.speaker}: ${e.text}`)
      .join('\n');

    const response = await this.openai.chat.completions.create({
      model: 'gpt-5.4-mini',
      max_completion_tokens: 80,
      temperature: 0,
      messages: [
        {
          role: 'system',
          content: `You classify sales call utterances. Respond ONLY with JSON:
{"is_actionable": boolean, "category": "question_response"|"objection_handling"|"pricing_inquiry"|"feature_question"|"closing_opportunity"|"general", "confidence": 0.0-1.0}

An utterance is "actionable" if it's a question, objection, pricing inquiry, feature request, or buying signal that a sales rep should respond to.`,
        },
        {
          role: 'user',
          content: `Recent context:\n${contextText}\n\nClient just said: "${text}"\n\nClassify:`,
        },
      ],
    });

    const raw = response.choices[0]?.message?.content?.trim();
    if (!raw) return null;

    try {
      const parsed = JSON.parse(raw);
      if (parsed.is_actionable) {
        return {
          category: parsed.category || 'general',
          confidence: parsed.confidence || 0.5,
        };
      }
    } catch {
      console.warn('[QuestionDetector] Failed to parse LLM response:', raw);
    }

    return null;
  }
}
