/**
 * evals/run.ts
 *
 * Evaluation harness for SuggestionEngine.
 *
 * - Loads evals/fixtures/golden.jsonl
 * - For each non-empty row, instantiates SuggestionEngine the same way the app does
 * - Calls generate() with the row's transcript + latest_turn
 * - Records actual output, latency, provider, and (if a "[NO_SUGGESTION]" was issued)
 * - Uses gpt-4o-mini as a judge against a 4-part rubric
 * - Writes evals/results/<timestamp>.json
 *
 * Run:
 *   OPENAI_API_KEY=sk-... npx tsx evals/run.ts
 *   (or: npm run eval — once package.json is updated)
 *
 * Optional env:
 *   EVAL_FILE=...           — override fixture path (default: evals/fixtures/golden.jsonl)
 *   EVAL_JUDGE_MODEL=...    — override judge model (default: gpt-4o-mini)
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { randomUUID } from 'crypto';
import OpenAI from 'openai';
import { SuggestionEngine } from '../electron/services/suggestion-engine.js';

// ── Debug mode (EVAL_DEBUG=1) ────────────────────────────────────
const DEBUG_MODE = process.env.EVAL_DEBUG === '1';
const DEBUG_DIR_REL = 'evals/debug';
import type {
  TranscriptEntry,
  DetectedQuestion,
  Suggestion,
  SuggestionStreamDelta,
} from '../src/types';

// ── Paths ────────────────────────────────────────────────────────
const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const FIXTURE = process.env.EVAL_FILE ?? join(ROOT, 'evals/fixtures/golden.jsonl');
const RESULTS_DIR = join(ROOT, 'evals/results');
const JUDGE_MODEL = process.env.EVAL_JUDGE_MODEL ?? 'gpt-4o-mini';

// ── Pricing estimates (sync with scripts/bench-models.ts) ────────
const PRICING_ESTIMATE: Record<string, [number, number]> = {
  'gpt-5.4-mini': [0.30, 1.20],
  'gpt-5.4-nano': [0.10, 0.40],
  'gpt-5.5':      [5.00, 20.00],
  'gpt-5.4':      [5.00, 15.00],
  'gpt-4o-mini':  [0.15, 0.60],
  'gpt-4o':       [2.50, 10.00],
};

function estimateCost(model: string, inTokens: number, outTokens: number): number {
  const [i, o] = PRICING_ESTIMATE[model] ?? [0, 0];
  return (inTokens / 1_000_000) * i + (outTokens / 1_000_000) * o;
}

// ── Fixture types ────────────────────────────────────────────────
interface FixtureRow {
  id: string;
  transcript: { speaker: 'client' | 'rep'; text: string; speakerName?: string }[];
  latest_turn: string;
  pdf_context: string;
  ideal_response: string;
  should_suggest: boolean;
}

interface JudgeScores {
  decisionCorrect: boolean | null; // null if judge couldn't decide
  grounded: number | null;          // 1-5 (null if pdf_context empty)
  spokenStyle: number | null;       // 1-5 (null if no suggestion expected/produced)
  intentMatch: number | null;       // 1-5 (null if no suggestion expected/produced)
  judgeNotes: string;
  judgeRaw?: string;                // raw judge response for debugging
}

interface RowResult {
  id: string;
  ranAt: string;
  latest_turn: string;
  expected: { ideal: string; should_suggest: boolean };
  actual: {
    output: string;            // empty string if [NO_SUGGESTION]
    suggested: boolean;        // true if engine produced a suggestion
    latencyMs: number;
    source?: 'pdf' | 'text' | 'web';
    rawStreamed: string;       // includes any [NO_SUGGESTION] marker
    error?: string;
  };
  scores: JudgeScores;
}

interface ResultFile {
  timestamp: string;
  judgeModel: string;
  fixturePath: string;
  totalRows: number;
  ranRows: number;
  skippedEmpty: number;
  durationMs: number;
  estimatedJudgeCostUsd: number;
  summary: {
    decisionAccuracy: string;       // e.g. "27/29"
    decisionAccuracyPct: number;
    avgGrounded: number | null;
    avgSpokenStyle: number | null;
    avgIntentMatch: number | null;
    avgLatencyMs: number;
    p50LatencyMs: number;
    p95LatencyMs: number;
  };
  rows: RowResult[];
}

// ── Helpers ──────────────────────────────────────────────────────
function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function percentile(xs: number[], p: number): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const i = Math.min(s.length - 1, Math.floor((p / 100) * s.length));
  return s[i];
}

function avg(xs: (number | null)[]): number | null {
  const nums = xs.filter((x): x is number => x !== null);
  if (!nums.length) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function loadFixtures(path: string): FixtureRow[] {
  const raw = readFileSync(path, 'utf-8');
  const rows: FixtureRow[] = [];
  let lineNo = 0;
  for (const line of raw.split('\n')) {
    lineNo++;
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('#')) continue;
    try {
      rows.push(JSON.parse(trimmed));
    } catch (e: any) {
      console.error(`❌ Invalid JSON on line ${lineNo}: ${e.message}`);
      process.exit(1);
    }
  }
  return rows;
}

function buildTranscriptEntries(row: FixtureRow): TranscriptEntry[] {
  const now = Date.now();
  const entries: TranscriptEntry[] = row.transcript.map((t, i) => ({
    id: `${row.id}-h${i}`,
    speaker: t.speaker === 'rep' ? 'me' : 'other',
    speakerName: t.speakerName ?? (t.speaker === 'rep' ? 'You (Sales Rep)' : 'Client'),
    text: t.text,
    timestamp: now - (row.transcript.length - i) * 5000,
    isFinal: true,
    confidence: 1,
  }));

  // Append latest_turn as the final client utterance (if not already there)
  const last = entries[entries.length - 1];
  if (!last || last.text !== row.latest_turn) {
    entries.push({
      id: `${row.id}-latest`,
      speaker: 'other',
      speakerName: 'Client',
      text: row.latest_turn,
      timestamp: now,
      isFinal: true,
      confidence: 1,
    });
  }
  return entries;
}

function buildQuestion(row: FixtureRow, entries: TranscriptEntry[]): DetectedQuestion {
  return {
    transcriptEntryId: entries[entries.length - 1].id,
    text: row.latest_turn,
    category: 'general',
    confidence: 1,
  };
}

// ── Debug capture: monkey-patch engine's internal OpenAI client ──
// Captures EVERY chat.completions.create call (model + full messages array)
// per row. Clears between rows. Only active when EVAL_DEBUG=1.
interface CapturedCall {
  model: string;
  messages: Array<{ role: string; content: string }>;
  maxTokens?: number;
  temperature?: number;
  stream: boolean;
}

let capturedCalls: CapturedCall[] = [];

function attachDebugCapture(engine: SuggestionEngine): void {
  const internalOpenAI = (engine as any).openai as OpenAI;
  if (!internalOpenAI) {
    console.warn('⚠️  Could not locate engine.openai for debug capture.');
    return;
  }
  const completions = (internalOpenAI.chat.completions as any);
  const orig = completions.create;
  completions.create = function (params: any, opts?: any) {
    capturedCalls.push({
      model: params.model,
      messages: params.messages ?? [],
      maxTokens: params.max_completion_tokens ?? params.max_tokens,
      temperature: params.temperature,
      stream: !!params.stream,
    });
    return orig.call(this, params, opts);
  };
  console.log(`🔍 EVAL_DEBUG=1 — wrapping OpenAI client; prompts will dump to ${DEBUG_DIR_REL}/`);
}

function dumpDebug(rootDir: string, rowId: string, rawStreamed: string): void {
  const debugDir = join(rootDir, DEBUG_DIR_REL);
  if (!existsSync(debugDir)) mkdirSync(debugDir, { recursive: true });

  // Prompt dump — each captured call separated by a clear header
  const lines: string[] = [];
  lines.push(`=================================================================`);
  lines.push(`ROW ${rowId} — ${capturedCalls.length} LLM call(s) captured`);
  lines.push(`=================================================================`);

  capturedCalls.forEach((call, idx) => {
    lines.push('');
    lines.push(`-----------------------------------------------------------------`);
    lines.push(`LLM CALL ${idx + 1}/${capturedCalls.length}`);
    lines.push(`  model:       ${call.model}`);
    lines.push(`  stream:      ${call.stream}`);
    lines.push(`  temperature: ${call.temperature ?? '(default)'}`);
    lines.push(`  max_tokens:  ${call.maxTokens ?? '(default)'}`);
    lines.push(`-----------------------------------------------------------------`);
    call.messages.forEach((m, mi) => {
      lines.push('');
      lines.push(`>>> message[${mi}] role=${m.role} <<<`);
      lines.push(m.content);
    });
  });

  writeFileSync(join(debugDir, `${rowId}.txt`), lines.join('\n'));
  writeFileSync(join(debugDir, `${rowId}.response.txt`), rawStreamed);
}

// ── Run engine on one row ────────────────────────────────────────
function runRow(
  engine: SuggestionEngine,
  row: FixtureRow
): Promise<{
  output: string;
  suggested: boolean;
  latencyMs: number;
  source?: 'pdf' | 'text' | 'web';
  rawStreamed: string;
  error?: string;
}> {
  return new Promise((resolve) => {
    const entries = buildTranscriptEntries(row);
    const question = buildQuestion(row, entries);

    let rawStreamed = '';
    let resolved = false;
    const start = Date.now();

    // Reset product knowledge for this row
    engine.setProductKnowledge(row.pdf_context ?? '');

    const onStream = (delta: SuggestionStreamDelta) => {
      rawStreamed += delta.text;
    };
    const onComplete = (s: Suggestion) => {
      if (resolved) return;
      resolved = true;
      resolve({
        output: s.text,
        suggested: true,
        latencyMs: Date.now() - start,
        source: s.source,
        rawStreamed,
      });
    };
    const onError = (err: Error) => {
      if (resolved) return;
      resolved = true;
      resolve({
        output: '',
        suggested: false,
        latencyMs: Date.now() - start,
        rawStreamed,
        error: err.message,
      });
    };

    engine
      .generate(question, entries, { onStream, onComplete, onError })
      .then(() => {
        // generate() resolved without onComplete being called → engine emitted [NO_SUGGESTION]
        if (!resolved) {
          resolved = true;
          resolve({
            output: '',
            suggested: false,
            latencyMs: Date.now() - start,
            rawStreamed,
          });
        }
      })
      .catch((err) => {
        if (resolved) return;
        resolved = true;
        resolve({
          output: '',
          suggested: false,
          latencyMs: Date.now() - start,
          rawStreamed,
          error: err.message,
        });
      });
  });
}

// ── Judge ────────────────────────────────────────────────────────
const JUDGE_SYSTEM = `You are an evaluation judge for a real-time sales-call AI assistant.
You score the assistant's output against an ideal response and a strict rubric.
Respond ONLY with a single JSON object — no prose, no markdown.

DETERMINISTIC RULE FOR decisionCorrect:
  - If should_suggest is true  AND actuallySuggested is true  → decisionCorrect = true
  - If should_suggest is false AND actuallySuggested is false → decisionCorrect = true
  - Otherwise                                                 → decisionCorrect = false
Do NOT let your prose interpretation override this rule. Score the boolean
purely from the two flags. (The runner will also recompute this field
deterministically as a backstop.)`;

interface JudgePayload {
  totalInputTokens: number;
  totalOutputTokens: number;
}

async function judge(
  oai: OpenAI,
  row: FixtureRow,
  actualOutput: string,
  actuallySuggested: boolean,
  payload: JudgePayload
): Promise<JudgeScores> {
  // For [NO_SUGGESTION] expected: only score "decisionCorrect"
  // For suggestion expected: score all 4 dimensions
  const userMsg = `ROW ID: ${row.id}

CONTEXT TRANSCRIPT (for scene-setting):
${row.transcript.map((t) => `[${t.speaker}] ${t.text}`).join('\n') || '(empty)'}

CLIENT'S LATEST TURN:
"${row.latest_turn}"

PRODUCT KNOWLEDGE PROVIDED TO THE ASSISTANT:
${row.pdf_context || '(none)'}

IDEAL RESPONSE A GREAT REP WOULD GIVE:
${row.ideal_response || '(no ideal — the assistant should output [NO_SUGGESTION])'}

EXPECTED DECISION: ${row.should_suggest ? 'SUGGEST a response' : 'OUTPUT [NO_SUGGESTION]'}

WHAT THE ASSISTANT ACTUALLY DID:
${actuallySuggested ? `Produced suggestion:\n"${actualOutput}"` : 'Output [NO_SUGGESTION] (no suggestion produced)'}

RUBRIC — score the assistant on these dimensions:

(a) decisionCorrect: did it correctly choose to suggest vs [NO_SUGGESTION]?
    Expected: ${row.should_suggest ? 'true (should have suggested)' : 'false (should have stayed silent)'}
    Actual:   ${actuallySuggested ? 'suggested' : '[NO_SUGGESTION]'}
    → boolean

(b) grounded: is the suggestion factually grounded in the product knowledge?
    Score 1-5. 5 = entirely grounded, 1 = invents prices/features/capabilities.
    If product knowledge is empty AND no suggestion was produced, return null.
    If a suggestion was produced with empty product knowledge, score on whether
    it stayed generic (5) or invented specifics (1).

(c) spokenStyle: does it sound like spoken English (contractions, no jargon, 1-3 sentences)?
    Score 1-5. Return null if no suggestion was produced.

(d) intentMatch: how close is the suggestion to the ideal in intent and direction?
    Score 1-5. 5 = same direction and tone, 1 = wrong direction.
    Return null if no suggestion was produced.

Respond with ONLY this JSON shape — no other text:
{
  "decisionCorrect": <boolean>,
  "grounded": <number|null>,
  "spokenStyle": <number|null>,
  "intentMatch": <number|null>,
  "judgeNotes": "<one sentence>"
}`;

  payload.totalInputTokens += Math.ceil((JUDGE_SYSTEM.length + userMsg.length) / 4); // rough estimate

  try {
    const resp = await oai.chat.completions.create({
      model: JUDGE_MODEL,
      temperature: 0,
      messages: [
        { role: 'system', content: JUDGE_SYSTEM },
        { role: 'user', content: userMsg },
      ],
      response_format: { type: 'json_object' },
    });

    const content = resp.choices[0]?.message?.content?.trim() ?? '{}';
    payload.totalOutputTokens += resp.usage?.completion_tokens ?? 0;
    if (resp.usage?.prompt_tokens) {
      payload.totalInputTokens = (payload.totalInputTokens - Math.ceil((JUDGE_SYSTEM.length + userMsg.length) / 4)) + resp.usage.prompt_tokens;
    }

    const parsed = JSON.parse(content);
    // Backstop: compute decisionCorrect deterministically from the two booleans,
    // ignoring whatever the judge returned. The judge is still the source of truth
    // for grounded / spokenStyle / intentMatch / judgeNotes.
    const deterministicDecision = row.should_suggest === actuallySuggested;
    return {
      decisionCorrect: deterministicDecision,
      grounded: typeof parsed.grounded === 'number' ? parsed.grounded : null,
      spokenStyle: typeof parsed.spokenStyle === 'number' ? parsed.spokenStyle : null,
      intentMatch: typeof parsed.intentMatch === 'number' ? parsed.intentMatch : null,
      judgeNotes: typeof parsed.judgeNotes === 'string' ? parsed.judgeNotes : '',
      judgeRaw: content,
    };
  } catch (err: any) {
    return {
      decisionCorrect: row.should_suggest === actuallySuggested,
      grounded: null,
      spokenStyle: null,
      intentMatch: null,
      judgeNotes: `[judge error: ${err.message}]`,
    };
  }
}

// ── Main ─────────────────────────────────────────────────────────
async function main() {
  const KEY = process.env.OPENAI_API_KEY;
  if (!KEY) {
    console.error('❌ OPENAI_API_KEY env var is not set.');
    process.exit(1);
  }

  if (!existsSync(FIXTURE)) {
    console.error(`❌ Fixture file not found: ${FIXTURE}`);
    process.exit(1);
  }

  const allRows = loadFixtures(FIXTURE);
  const validRows = allRows.filter((r) => r.latest_turn && r.latest_turn.trim().length > 0);
  const skipped = allRows.length - validRows.length;

  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(`📋 Loaded ${allRows.length} fixture rows from ${FIXTURE}`);
  console.log(`   • ${validRows.length} ready to run`);
  console.log(`   • ${skipped} skipped (empty templates — fill in latest_turn to enable)`);
  console.log(`   • Judge model: ${JUDGE_MODEL}`);
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

  if (!validRows.length) {
    console.warn('⚠️  No rows to run. Fill in fixture rows and try again.');
    process.exit(0);
  }

  const oai = new OpenAI({ apiKey: KEY });
  const engine = new SuggestionEngine(KEY);

  if (DEBUG_MODE) attachDebugCapture(engine);

  const judgePayload: JudgePayload = { totalInputTokens: 0, totalOutputTokens: 0 };
  const results: RowResult[] = [];
  const overallStart = Date.now();

  for (let i = 0; i < validRows.length; i++) {
    const row = validRows[i];
    process.stdout.write(`[${i + 1}/${validRows.length}] ${row.id} ... `);

    if (DEBUG_MODE) capturedCalls = []; // reset per row
    const actual = await runRow(engine, row);
    if (DEBUG_MODE) dumpDebug(ROOT, row.id, actual.rawStreamed);
    process.stdout.write(`engine ${actual.latencyMs}ms${actual.suggested ? '' : ' (no suggestion)'} ... `);

    const scores = await judge(oai, row, actual.output, actual.suggested, judgePayload);
    console.log(
      `decision=${scores.decisionCorrect === null ? '?' : scores.decisionCorrect ? '✅' : '❌'} ` +
      `grounded=${scores.grounded ?? '-'} style=${scores.spokenStyle ?? '-'} intent=${scores.intentMatch ?? '-'}`
    );

    results.push({
      id: row.id,
      ranAt: new Date().toISOString(),
      latest_turn: row.latest_turn,
      expected: { ideal: row.ideal_response, should_suggest: row.should_suggest },
      actual,
      scores,
    });
  }

  // Aggregate
  const decisionCorrectCount = results.filter((r) => r.scores.decisionCorrect === true).length;
  const decisionTotal = results.filter((r) => r.scores.decisionCorrect !== null).length;
  const latencies = results.map((r) => r.actual.latencyMs);

  const aggregate: ResultFile['summary'] = {
    decisionAccuracy: `${decisionCorrectCount}/${decisionTotal}`,
    decisionAccuracyPct: decisionTotal ? +(decisionCorrectCount / decisionTotal * 100).toFixed(1) : 0,
    avgGrounded: avg(results.map((r) => r.scores.grounded)),
    avgSpokenStyle: avg(results.map((r) => r.scores.spokenStyle)),
    avgIntentMatch: avg(results.map((r) => r.scores.intentMatch)),
    avgLatencyMs: latencies.length ? +(latencies.reduce((a, b) => a + b, 0) / latencies.length).toFixed(0) : 0,
    p50LatencyMs: median(latencies),
    p95LatencyMs: percentile(latencies, 95),
  };

  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const outFile: ResultFile = {
    timestamp: ts,
    judgeModel: JUDGE_MODEL,
    fixturePath: FIXTURE,
    totalRows: allRows.length,
    ranRows: validRows.length,
    skippedEmpty: skipped,
    durationMs: Date.now() - overallStart,
    estimatedJudgeCostUsd: estimateCost(JUDGE_MODEL, judgePayload.totalInputTokens, judgePayload.totalOutputTokens),
    summary: aggregate,
    rows: results,
  };

  if (!existsSync(RESULTS_DIR)) mkdirSync(RESULTS_DIR, { recursive: true });
  const outPath = join(RESULTS_DIR, `${ts}.json`);
  writeFileSync(outPath, JSON.stringify(outFile, null, 2));

  console.log('');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('📊 SUMMARY');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(`   Rows ran:           ${validRows.length}/${allRows.length}`);
  console.log(`   Decision accuracy:  ${aggregate.decisionAccuracy} (${aggregate.decisionAccuracyPct}%)`);
  console.log(`   Avg grounded:       ${aggregate.avgGrounded?.toFixed(2) ?? 'n/a'} / 5`);
  console.log(`   Avg spoken style:   ${aggregate.avgSpokenStyle?.toFixed(2) ?? 'n/a'} / 5`);
  console.log(`   Avg intent match:   ${aggregate.avgIntentMatch?.toFixed(2) ?? 'n/a'} / 5`);
  console.log(`   Avg latency:        ${aggregate.avgLatencyMs}ms (p50=${aggregate.p50LatencyMs}, p95=${aggregate.p95LatencyMs})`);
  console.log(`   Judge cost (est):   $${outFile.estimatedJudgeCostUsd.toFixed(6)}`);
  console.log(`   Duration:           ${(outFile.durationMs / 1000).toFixed(1)}s`);
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(`💾 Saved to ${outPath}`);

  await engine.destroy().catch(() => {});
}

main().catch((err) => {
  console.error('❌ Eval run failed:', err);
  process.exit(1);
});
