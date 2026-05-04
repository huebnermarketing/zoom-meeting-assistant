/**
 * evals/compare.ts
 *
 * Diff two evaluation result files. Shows per-row deltas and aggregate change.
 *
 * Run:
 *   npx tsx evals/compare.ts <baseline.json> <candidate.json>
 *
 * The first arg is treated as the baseline ("before"), the second as the
 * candidate ("after"). Improvements are reported as positive deltas.
 */

import { readFileSync, existsSync } from 'fs';

interface JudgeScores {
  decisionCorrect: boolean | null;
  grounded: number | null;
  spokenStyle: number | null;
  intentMatch: number | null;
  judgeNotes: string;
}

interface RowResult {
  id: string;
  latest_turn: string;
  expected: { ideal: string; should_suggest: boolean };
  actual: { output: string; suggested: boolean; latencyMs: number; source?: string };
  scores: JudgeScores;
}

interface ResultFile {
  timestamp: string;
  judgeModel: string;
  totalRows: number;
  ranRows: number;
  estimatedJudgeCostUsd: number;
  summary: {
    decisionAccuracy: string;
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

function load(path: string): ResultFile {
  if (!existsSync(path)) {
    console.error(`❌ File not found: ${path}`);
    process.exit(1);
  }
  return JSON.parse(readFileSync(path, 'utf-8'));
}

const args = process.argv.slice(2);
if (args.length !== 2) {
  console.error('Usage: npx tsx evals/compare.ts <baseline.json> <candidate.json>');
  process.exit(1);
}

const [baselinePath, candidatePath] = args;
const baseline = load(baselinePath);
const candidate = load(candidatePath);

// ── Helpers ──────────────────────────────────────────────────────
const sign = (n: number, digits = 2): string => {
  if (n === 0) return '   0';
  return (n > 0 ? '+' : '') + n.toFixed(digits);
};

const arrow = (delta: number, betterIsHigher = true): string => {
  if (delta === 0) return '═';
  const better = betterIsHigher ? delta > 0 : delta < 0;
  return better ? '🟢▲' : '🔴▼';
};

// ── Header ───────────────────────────────────────────────────────
console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
console.log('🔬 Eval Comparison');
console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
console.log(`Baseline:  ${baselinePath}`);
console.log(`           ${baseline.timestamp}  rows=${baseline.ranRows}`);
console.log(`Candidate: ${candidatePath}`);
console.log(`           ${candidate.timestamp}  rows=${candidate.ranRows}`);
console.log('');

// ── Aggregate diff ───────────────────────────────────────────────
const aggDecisionDelta = candidate.summary.decisionAccuracyPct - baseline.summary.decisionAccuracyPct;
const aggGroundDelta = (candidate.summary.avgGrounded ?? 0) - (baseline.summary.avgGrounded ?? 0);
const aggStyleDelta = (candidate.summary.avgSpokenStyle ?? 0) - (baseline.summary.avgSpokenStyle ?? 0);
const aggIntentDelta = (candidate.summary.avgIntentMatch ?? 0) - (baseline.summary.avgIntentMatch ?? 0);
const aggLatencyDelta = candidate.summary.avgLatencyMs - baseline.summary.avgLatencyMs;
const aggP95Delta = candidate.summary.p95LatencyMs - baseline.summary.p95LatencyMs;
const aggCostDelta = candidate.estimatedJudgeCostUsd - baseline.estimatedJudgeCostUsd;

console.log('📊 AGGREGATE');
console.log('─────────────────────────────────────────────────────────────────────');
console.log(`   Decision accuracy:  ${baseline.summary.decisionAccuracyPct}%  →  ${candidate.summary.decisionAccuracyPct}%   ${arrow(aggDecisionDelta)} ${sign(aggDecisionDelta, 1)}pp`);
console.log(`   Avg grounded:       ${baseline.summary.avgGrounded?.toFixed(2) ?? '-'}  →  ${candidate.summary.avgGrounded?.toFixed(2) ?? '-'}    ${arrow(aggGroundDelta)} ${sign(aggGroundDelta)}`);
console.log(`   Avg spoken style:   ${baseline.summary.avgSpokenStyle?.toFixed(2) ?? '-'}  →  ${candidate.summary.avgSpokenStyle?.toFixed(2) ?? '-'}    ${arrow(aggStyleDelta)} ${sign(aggStyleDelta)}`);
console.log(`   Avg intent match:   ${baseline.summary.avgIntentMatch?.toFixed(2) ?? '-'}  →  ${candidate.summary.avgIntentMatch?.toFixed(2) ?? '-'}    ${arrow(aggIntentDelta)} ${sign(aggIntentDelta)}`);
console.log(`   Avg latency:        ${baseline.summary.avgLatencyMs}ms  →  ${candidate.summary.avgLatencyMs}ms    ${arrow(aggLatencyDelta, false)} ${sign(aggLatencyDelta, 0)}ms`);
console.log(`   P95 latency:        ${baseline.summary.p95LatencyMs}ms  →  ${candidate.summary.p95LatencyMs}ms    ${arrow(aggP95Delta, false)} ${sign(aggP95Delta, 0)}ms`);
console.log(`   Judge cost:         $${baseline.estimatedJudgeCostUsd.toFixed(6)}  →  $${candidate.estimatedJudgeCostUsd.toFixed(6)}   ${arrow(aggCostDelta, false)} $${sign(aggCostDelta, 6)}`);
console.log('');

// ── Per-row diff ─────────────────────────────────────────────────
const baselineMap = new Map(baseline.rows.map((r) => [r.id, r]));
const candidateMap = new Map(candidate.rows.map((r) => [r.id, r]));
const allIds = Array.from(new Set([...baselineMap.keys(), ...candidateMap.keys()])).sort();

interface RowDiff {
  id: string;
  decisionDelta: 'fixed' | 'broke' | 'same' | 'missing';
  intentDelta: number;     // candidate - baseline
  groundDelta: number;
  styleDelta: number;
  latencyDelta: number;
}

const diffs: RowDiff[] = [];
for (const id of allIds) {
  const b = baselineMap.get(id);
  const c = candidateMap.get(id);
  if (!b || !c) {
    diffs.push({
      id,
      decisionDelta: 'missing',
      intentDelta: 0, groundDelta: 0, styleDelta: 0,
      latencyDelta: 0,
    });
    continue;
  }
  let decisionDelta: RowDiff['decisionDelta'] = 'same';
  if (b.scores.decisionCorrect === false && c.scores.decisionCorrect === true) decisionDelta = 'fixed';
  if (b.scores.decisionCorrect === true && c.scores.decisionCorrect === false) decisionDelta = 'broke';

  diffs.push({
    id,
    decisionDelta,
    intentDelta: (c.scores.intentMatch ?? 0) - (b.scores.intentMatch ?? 0),
    groundDelta: (c.scores.grounded ?? 0) - (b.scores.grounded ?? 0),
    styleDelta: (c.scores.spokenStyle ?? 0) - (b.scores.spokenStyle ?? 0),
    latencyDelta: c.actual.latencyMs - b.actual.latencyMs,
  });
}

const fixed = diffs.filter((d) => d.decisionDelta === 'fixed');
const broke = diffs.filter((d) => d.decisionDelta === 'broke');
const intentImproved = diffs.filter((d) => d.intentDelta > 0).sort((a, b) => b.intentDelta - a.intentDelta);
const intentRegressed = diffs.filter((d) => d.intentDelta < 0).sort((a, b) => a.intentDelta - b.intentDelta);
const missing = diffs.filter((d) => d.decisionDelta === 'missing');

console.log('📋 PER-ROW CHANGES');
console.log('─────────────────────────────────────────────────────────────────────');

if (fixed.length) {
  console.log(`🟢 Decision FIXED in ${fixed.length} row(s):`);
  for (const d of fixed) console.log(`   • ${d.id}  intent ${sign(d.intentDelta, 0)}  latency ${sign(d.latencyDelta, 0)}ms`);
  console.log('');
}

if (broke.length) {
  console.log(`🔴 Decision BROKE in ${broke.length} row(s):`);
  for (const d of broke) console.log(`   • ${d.id}  intent ${sign(d.intentDelta, 0)}  latency ${sign(d.latencyDelta, 0)}ms`);
  console.log('');
}

if (intentImproved.length) {
  console.log(`🟢 Intent score IMPROVED in ${intentImproved.length} row(s) (top 5):`);
  for (const d of intentImproved.slice(0, 5)) {
    console.log(`   • ${d.id}  intent ${sign(d.intentDelta, 0)}  ground ${sign(d.groundDelta, 0)}  style ${sign(d.styleDelta, 0)}`);
  }
  console.log('');
}

if (intentRegressed.length) {
  console.log(`🔴 Intent score REGRESSED in ${intentRegressed.length} row(s) (worst 5):`);
  for (const d of intentRegressed.slice(0, 5)) {
    console.log(`   • ${d.id}  intent ${sign(d.intentDelta, 0)}  ground ${sign(d.groundDelta, 0)}  style ${sign(d.styleDelta, 0)}`);
  }
  console.log('');
}

if (missing.length) {
  console.log(`⚠️  ${missing.length} row(s) only present in one file:`);
  for (const d of missing.slice(0, 10)) {
    const where = baselineMap.has(d.id) ? 'baseline only' : 'candidate only';
    console.log(`   • ${d.id}  (${where})`);
  }
  console.log('');
}

console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

// ── Verdict ──────────────────────────────────────────────────────
const wins =
  (aggDecisionDelta > 0 ? 1 : 0) +
  (aggGroundDelta > 0 ? 1 : 0) +
  (aggStyleDelta > 0 ? 1 : 0) +
  (aggIntentDelta > 0 ? 1 : 0) +
  (aggLatencyDelta < 0 ? 1 : 0); // lower latency is a win

const losses =
  (aggDecisionDelta < 0 ? 1 : 0) +
  (aggGroundDelta < 0 ? 1 : 0) +
  (aggStyleDelta < 0 ? 1 : 0) +
  (aggIntentDelta < 0 ? 1 : 0) +
  (aggLatencyDelta > 0 ? 1 : 0);

console.log(`Verdict: candidate wins on ${wins} dimension(s), regresses on ${losses} of 5 tracked.`);
if (broke.length > 0) {
  console.log(`⚠️  ${broke.length} decision regression(s) — investigate before promoting.`);
}
console.log('');
