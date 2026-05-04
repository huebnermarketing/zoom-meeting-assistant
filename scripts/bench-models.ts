/**
 * bench-models.ts
 *
 * One-time benchmark for the four candidate models in the fallback chain.
 * Sends 5 representative sales prompts to each model with the same system
 * prompt and temperature, captures:
 *   - Time to first token (TTFT)
 *   - Total wall time
 *   - Output token count (from stream usage)
 * Reports median over the 5 prompts per model and rough cost.
 *
 * Run:
 *   OPENAI_API_KEY=sk-... npx tsx scripts/bench-models.ts
 *
 * Does NOT change production code.
 */

import OpenAI from 'openai';

const KEY = process.env.OPENAI_API_KEY;
if (!KEY) {
  console.error('❌ OPENAI_API_KEY not set.');
  process.exit(1);
}

const client = new OpenAI({ apiKey: KEY });

// ── Models under test ────────────────────────────────────────────
const MODELS = [
  'gpt-5.4-mini',
  'gpt-5.4-nano',
  'gpt-5.5',
  'gpt-5.4',
];

// ── Pricing — ESTIMATES based on OpenAI tier patterns. ────────────
// Verify against https://openai.com/api/pricing before basing decisions on $.
// Format: [input $/1M tokens, output $/1M tokens]
const PRICING_ESTIMATE: Record<string, [number, number]> = {
  'gpt-5.4-mini': [0.30, 1.20],
  'gpt-5.4-nano': [0.10, 0.40],
  'gpt-5.5':      [5.00, 20.00],
  'gpt-5.4':      [5.00, 15.00],
};

// ── System prompt — slimmed copy of DEFAULT_SYSTEM_PROMPT ────────
// Trimmed slightly to keep the benchmark prompt size representative
// without being absurdly long.
const SYSTEM_PROMPT = `You are a real-time AI sales assistant. Output only what the rep should say.

If the latest message is from the SALES REP (uses "we offer", "we provide", "I'd be happy to", or sounds like an explanation), output exactly: [NO_SUGGESTION]

If the latest message is from the CLIENT (asks a question, raises an objection, or shows interest), generate a natural 1-3 sentence spoken response.

Style: contractions, casual fillers ("So", "Yeah"), no jargon, no markdown, no labels, no quotes. If unsure, output [NO_SUGGESTION].`;

// ── 5 representative sales prompts ───────────────────────────────
const PROMPTS = [
  // 1. Direct service question
  `CONVERSATION:
> Hi, thanks for the call.
> Yeah, happy to chat.

CLIENT: "What services do you actually offer?"

Suggest what I should say next:`,

  // 2. Pricing objection
  `CONVERSATION:
> So we usually scope pricing per project after a discovery call.
> Pricing varies based on scope and timeline.

CLIENT: "Honestly that sounds expensive. Why so much?"

Suggest what I should say next:`,

  // 3. Follow-up referencing earlier context (pronoun resolution)
  `CONVERSATION:
> We help with three things mainly: SEO, web design, and brand strategy.
> Each is bundled or standalone.

CLIENT: "Tell me more about the second one."

Suggest what I should say next:`,

  // 4. Rep speech — should yield [NO_SUGGESTION]
  `CONVERSATION:
> Got it.
> Sure.

CLIENT: "We offer a full-service approach including strategy, design, and ongoing optimization."

Suggest what I should say next:`,

  // 5. Greeting / discovery opener
  `CONVERSATION:
(start of call)

CLIENT: "Hey, nice to meet you. Can you tell me a bit about your company?"

Suggest what I should say next:`,
];

// ── Helpers ──────────────────────────────────────────────────────
const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

interface RunResult {
  ttft: number;
  total: number;
  inputTokens: number;
  outputTokens: number;
  ok: boolean;
  err?: string;
}

async function runOne(model: string, userPrompt: string): Promise<RunResult> {
  const start = Date.now();
  let firstTokenAt = 0;
  let outputTokens = 0;
  let inputTokens = 0;

  try {
    const stream = await client.chat.completions.create({
      model,
      max_completion_tokens: 120,
      temperature: 0.3,
      stream: true,
      stream_options: { include_usage: true },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userPrompt },
      ],
    });

    for await (const chunk of stream) {
      // First content delta = first token
      const delta = chunk.choices?.[0]?.delta?.content;
      if (delta && firstTokenAt === 0) firstTokenAt = Date.now();

      // Final chunk has usage info when stream_options.include_usage = true
      if (chunk.usage) {
        inputTokens = chunk.usage.prompt_tokens ?? 0;
        outputTokens = chunk.usage.completion_tokens ?? 0;
      }
    }

    const total = Date.now() - start;
    const ttft = firstTokenAt > 0 ? firstTokenAt - start : total;

    return { ttft, total, inputTokens, outputTokens, ok: true };
  } catch (err: any) {
    return {
      ttft: 0,
      total: Date.now() - start,
      inputTokens: 0,
      outputTokens: 0,
      ok: false,
      err: err.message ?? String(err),
    };
  }
}

interface ModelStats {
  model: string;
  ttftMedian: number;
  totalMedian: number;
  outTokensMedian: number;
  inTokensMedian: number;
  costPerReqEstimate: number;
  failures: number;
  errs: string[];
}

async function benchModel(model: string): Promise<ModelStats> {
  console.log(`\n▶ Benchmarking ${model} (${PROMPTS.length} prompts)…`);

  const results: RunResult[] = [];
  for (let i = 0; i < PROMPTS.length; i++) {
    process.stdout.write(`  [${i + 1}/${PROMPTS.length}] `);
    const r = await runOne(model, PROMPTS[i]);
    if (r.ok) {
      console.log(`ttft=${r.ttft}ms total=${r.total}ms in=${r.inputTokens} out=${r.outputTokens}`);
    } else {
      console.log(`❌ ERROR: ${r.err}`);
    }
    results.push(r);
  }

  const ok = results.filter((r) => r.ok);
  const failures = results.filter((r) => !r.ok);

  const ttftMedian = ok.length ? median(ok.map((r) => r.ttft)) : 0;
  const totalMedian = ok.length ? median(ok.map((r) => r.total)) : 0;
  const outTokensMedian = ok.length ? median(ok.map((r) => r.outputTokens)) : 0;
  const inTokensMedian = ok.length ? median(ok.map((r) => r.inputTokens)) : 0;

  const [inPrice, outPrice] = PRICING_ESTIMATE[model] ?? [0, 0];
  const costPerReqEstimate =
    (inTokensMedian / 1_000_000) * inPrice +
    (outTokensMedian / 1_000_000) * outPrice;

  return {
    model,
    ttftMedian,
    totalMedian,
    outTokensMedian,
    inTokensMedian,
    costPerReqEstimate,
    failures: failures.length,
    errs: failures.map((f) => f.err ?? 'unknown').slice(0, 2),
  };
}

function printTable(stats: ModelStats[]) {
  const header = ['Model', 'TTFT (ms)', 'Total (ms)', 'In tok', 'Out tok', '$/req (est)', 'Fail'];
  const rows = stats.map((s) => [
    s.model,
    s.ttftMedian.toFixed(0),
    s.totalMedian.toFixed(0),
    s.inTokensMedian.toFixed(0),
    s.outTokensMedian.toFixed(0),
    `$${s.costPerReqEstimate.toFixed(6)}`,
    `${s.failures}/${PROMPTS.length}`,
  ]);

  // Compute column widths
  const all = [header, ...rows];
  const widths = header.map((_, col) =>
    Math.max(...all.map((r) => String(r[col]).length))
  );

  const fmt = (row: string[]) =>
    row.map((cell, i) => String(cell).padEnd(widths[i])).join('  ');

  console.log('');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('📊 Benchmark Results — median over 5 prompts at temp=0.3');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(fmt(header));
  console.log(widths.map((w) => '─'.repeat(w)).join('  '));
  for (const r of rows) console.log(fmt(r));
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('');
  console.log('⚠️  Pricing is ESTIMATED — verify at https://openai.com/api/pricing.');
  console.log('   Update PRICING_ESTIMATE in scripts/bench-models.ts if numbers differ.');

  for (const s of stats) {
    if (s.failures > 0) {
      console.log(`\n❌ ${s.model} had ${s.failures} failure(s):`);
      for (const e of s.errs) console.log(`   - ${e}`);
    }
  }
}

async function main() {
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(`🏁 Bench: ${MODELS.length} models × ${PROMPTS.length} prompts = ${MODELS.length * PROMPTS.length} requests`);
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

  const stats: ModelStats[] = [];
  for (const m of MODELS) {
    stats.push(await benchModel(m));
  }

  printTable(stats);
}

main().catch((err) => {
  console.error('❌ Bench failed:', err);
  process.exit(1);
});
