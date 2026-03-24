import OpenAI from 'openai'
import { z } from 'zod'
import { v4 as uuid } from 'uuid'
import type { Settings, Suggestion } from '../../types'
import { logger } from '../utils/logger'
import { COMPANY_POLICY } from './company-policy'

const SkipSchema = z.object({
  skip: z.literal(true)
})

const SuggestionSchema = z.object({
  skip: z.literal(false).optional(),
  type: z.enum(['objection', 'question', 'buying_signal', 'small_talk', 'general']),
  urgency: z.enum(['high', 'medium', 'low']),
  questionAsked: z.string(),
  sayThis: z.string(),
  keyPoints: z.array(z.string()).max(3),
  nextStep: z.string()
})

const ResponseSchema = z.union([SkipSchema, SuggestionSchema])

let lastCallTime = 0
const MIN_INTERVAL_MS = 3000

// Try models in order of preference — newest first
const MODELS_TO_TRY = ['gpt-4.1', 'gpt-4.1-mini', 'gpt-4.1-nano', 'gpt-4o', 'gpt-4o-mini']
let workingModel: string | null = null

function buildSystemPrompt(settings: Settings): string {
  return `You are a real-time AI coach helping a sales rep during a live Zoom call. You ONLY speak up when the prospect says something the rep needs to respond to.

Company: ${settings.companyName}
Product/Context: ${settings.productDescription}
Rep name: ${settings.repName}
Common objections: ${settings.topObjections}

COMPANY POLICIES (use these to answer policy-related questions):
${COMPANY_POLICY}

YOUR ROLE:
- You are coaching the rep on WHAT TO SAY NEXT
- Only respond when the prospect asks a question, raises an objection, shows hesitation, or says something that needs a reply
- Do NOT respond to small talk, greetings, or filler ("okay", "thank you", "bye bye", "sounds good")
- Do NOT respond to statements that don't need a reply

DECISION RULES:
1. If the prospect asked a direct question → type "question", tell the rep exactly what to answer
2. If the prospect raised a concern/objection → type "objection", give the rep a rebuttal to say
3. If the prospect showed buying interest → type "buying_signal", tell the rep how to close
4. If the prospect said something that does NOT need a response → respond with EXACTLY: {"skip": true}

FORMAT — respond ONLY with valid JSON, no markdown, no explanation:
If the rep should respond:
{
  "skip": false,
  "type": "objection|question|buying_signal",
  "urgency": "high|medium|low",
  "questionAsked": "rephrase what the prospect asked/said in 1 short sentence",
  "sayThis": "the EXACT words the rep should say out loud, 1-3 sentences",
  "keyPoints": ["supporting point 1", "supporting point 2"],
  "nextStep": "what to do after saying this"
}

If the rep should NOT respond (small talk, filler, no question):
{"skip": true}`
}

function createFallback(sessionId: string, prospectText: string, latencyMs: number): Suggestion {
  return {
    id: uuid(),
    sessionId,
    type: 'general',
    urgency: 'low',
    headline: 'Listen carefully and take notes',
    suggestion: 'Continue listening. A suggestion will appear shortly.',
    bullets: [],
    followUp: 'Ask an open-ended question to keep the conversation going',
    triggeredBy: prospectText,
    latencyMs,
    timestamp: new Date()
  }
}

export async function generateSuggestion(
  apiKey: string,
  settings: Settings,
  sessionId: string,
  prospectText: string,
  recentContext: string[]
): Promise<Suggestion | null> {
  const now = Date.now()
  if (now - lastCallTime < MIN_INTERVAL_MS) {
    logger.debug({ sessionId, timeSinceLastCall: now - lastCallTime }, 'Rate limited, skipping OpenAI call')
    return null
  }
  lastCallTime = now

  const startTime = Date.now()
  const client = new OpenAI({ apiKey })

  const contextBlock = recentContext.length > 0
    ? `Recent conversation:\n${recentContext.join('\n')}\n\nProspect just said: "${prospectText}"`
    : `Prospect said: "${prospectText}"`

  const systemPrompt = buildSystemPrompt(settings)

  // Determine which models to try
  const modelsToAttempt = workingModel ? [workingModel, ...MODELS_TO_TRY.filter(m => m !== workingModel)] : MODELS_TO_TRY

  for (const model of modelsToAttempt) {
    try {
      logger.info({ sessionId, model }, 'Trying OpenAI model')

      const response = await Promise.race([
        client.chat.completions.create({
          model,
          max_tokens: 500,
          temperature: 0.7,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: contextBlock }
          ]
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('timeout')), 8000)
        )
      ])

      const content = response.choices[0]?.message?.content
      if (!content) {
        logger.warn({ sessionId, model }, 'Empty response from model')
        continue
      }

      const latencyMs = Date.now() - startTime
      workingModel = model
      logger.info({ sessionId, latencyMs, model }, 'OpenAI suggestion received')

      const parsed: unknown = JSON.parse(content)
      const validated = ResponseSchema.parse(parsed)

      // If AI says skip — prospect didn't ask anything that needs a reply
      if ('skip' in validated && validated.skip === true) {
        logger.info({ sessionId, latencyMs, model, prospectText }, 'AI decided no response needed — skipping')
        return null
      }

      // Map new fields to Suggestion interface
      const suggestion = validated as z.infer<typeof SuggestionSchema>
      return {
        id: uuid(),
        sessionId,
        type: suggestion.type,
        urgency: suggestion.urgency,
        headline: suggestion.questionAsked,
        suggestion: suggestion.sayThis,
        bullets: suggestion.keyPoints,
        followUp: suggestion.nextStep,
        triggeredBy: prospectText,
        latencyMs,
        timestamp: new Date()
      }
    } catch (err) {
      const errStr = String(err)
      logger.warn({ sessionId, model, err: errStr }, 'Model attempt failed')

      // If it's a timeout, don't try more models — they'll all be slow
      if (errStr.includes('timeout')) {
        break
      }

      // For any other error (model not found, billing, etc.), try next model
      continue
    }
  }

  // All models failed
  const latencyMs = Date.now() - startTime
  logger.error({ sessionId, latencyMs }, 'All OpenAI models failed — returning fallback')
  return createFallback(sessionId, prospectText, latencyMs)
}

export function resetRateLimit(): void {
  lastCallTime = 0
  workingModel = null
}
