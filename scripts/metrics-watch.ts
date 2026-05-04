/**
 * scripts/metrics-watch.ts
 *
 * Tails logs/provider-metrics.jsonl and prints when stats change MEANINGFULLY.
 * "Meaningfully" means any of:
 *   - new max total_ms (slowest request ever recorded)
 *   - p95 of total_ms shifted by >10% from last printed snapshot
 *   - any provider's win-rate share changed by >5 percentage points
 *   - count crosses a round number (every 25 requests)
 *
 * Run:  npm run metrics:watch
 *       (Ctrl+C to stop)
 */

import { existsSync, statSync, openSync, readSync, closeSync } from 'fs';
import { join } from 'path';

interface MetricRecord {
  ts: string;
  winner: string;
  ttft_ms: number;
  ttft_from_race_start_ms: number;
  total_ms: number;
}

interface Snapshot {
  count: number;
  winners: Record<string, number>;
  p95Total: number;
  maxTotal: number;
  avgTotal: number;
}

const FILE = process.argv[2] ?? join(process.cwd(), 'logs/provider-metrics.jsonl');
const POLL_MS = 1000;
const ROUND_EVERY = 25;
const P95_DELTA_PCT = 10;
const WIN_DELTA_PP = 5;

let bytePos = 0;
let buffer = '';
const records: MetricRecord[] = [];
let lastSnapshot: Snapshot | null = null;

function readNew(): MetricRecord[] {
  if (!existsSync(FILE)) return [];
  const st = statSync(FILE);
  if (st.size < bytePos) {
    // file rotated/truncated; restart
    bytePos = 0;
    buffer = '';
  }
  if (st.size === bytePos) return [];
  const fd = openSync(FILE, 'r');
  const buf = Buffer.alloc(st.size - bytePos);
  readSync(fd, buf, 0, buf.length, bytePos);
  closeSync(fd);
  bytePos = st.size;
  buffer += buf.toString('utf-8');

  const newOnes: MetricRecord[] = [];
  while (true) {
    const nl = buffer.indexOf('\n');
    if (nl < 0) break;
    const line = buffer.slice(0, nl).trim();
    buffer = buffer.slice(nl + 1);
    if (!line) continue;
    try {
      newOnes.push(JSON.parse(line));
    } catch {
      // skip malformed
    }
  }
  return newOnes;
}

function percentile(xs: number[], p: number): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const i = Math.min(s.length - 1, Math.floor((p / 100) * s.length));
  return s[i];
}

function snapshot(): Snapshot {
  const totals = records.map((r) => r.total_ms);
  const winners: Record<string, number> = {};
  for (const r of records) winners[r.winner] = (winners[r.winner] ?? 0) + 1;
  const sum = totals.reduce((a, b) => a + b, 0);
  return {
    count: records.length,
    winners,
    p95Total: percentile(totals, 95),
    maxTotal: totals.length ? Math.max(...totals) : 0,
    avgTotal: totals.length ? sum / totals.length : 0,
  };
}

function shareChange(prev: Snapshot, curr: Snapshot): { name: string; deltaPp: number }[] {
  const out: { name: string; deltaPp: number }[] = [];
  const allNames = new Set([...Object.keys(prev.winners), ...Object.keys(curr.winners)]);
  for (const name of allNames) {
    const prevPct = prev.count ? ((prev.winners[name] ?? 0) / prev.count) * 100 : 0;
    const currPct = curr.count ? ((curr.winners[name] ?? 0) / curr.count) * 100 : 0;
    const delta = currPct - prevPct;
    if (Math.abs(delta) >= WIN_DELTA_PP) out.push({ name, deltaPp: delta });
  }
  return out;
}

function fmtSnapshot(s: Snapshot): string {
  const winShares = Object.entries(s.winners)
    .sort((a, b) => b[1] - a[1])
    .map(([name, c]) => `${name}=${((c / s.count) * 100).toFixed(0)}%`)
    .join('  ');
  return `n=${s.count}  avg=${s.avgTotal.toFixed(0)}ms  p95=${s.p95Total}ms  max=${s.maxTotal}ms  [${winShares}]`;
}

function check() {
  const newRecs = readNew();
  if (!newRecs.length) return;
  records.push(...newRecs);
  const curr = snapshot();

  const reasons: string[] = [];

  // First record ever
  if (!lastSnapshot) {
    reasons.push('first record');
  } else {
    // New max
    if (curr.maxTotal > lastSnapshot.maxTotal) {
      reasons.push(`NEW MAX total_ms ${lastSnapshot.maxTotal} → ${curr.maxTotal}`);
    }
    // p95 drift > 10%
    if (lastSnapshot.p95Total > 0) {
      const deltaPct = Math.abs((curr.p95Total - lastSnapshot.p95Total) / lastSnapshot.p95Total) * 100;
      if (deltaPct >= P95_DELTA_PCT) {
        const dir = curr.p95Total > lastSnapshot.p95Total ? '↑' : '↓';
        reasons.push(`p95 ${dir} ${lastSnapshot.p95Total}ms → ${curr.p95Total}ms (${deltaPct.toFixed(1)}%)`);
      }
    }
    // Provider share shift > 5pp
    const shifts = shareChange(lastSnapshot, curr);
    for (const s of shifts) {
      const dir = s.deltaPp > 0 ? '↑' : '↓';
      reasons.push(`share ${s.name} ${dir} ${Math.abs(s.deltaPp).toFixed(1)}pp`);
    }
    // Round-number checkpoint
    const prevBucket = Math.floor(lastSnapshot.count / ROUND_EVERY);
    const currBucket = Math.floor(curr.count / ROUND_EVERY);
    if (currBucket > prevBucket) {
      reasons.push(`reached n=${currBucket * ROUND_EVERY}`);
    }
  }

  if (reasons.length) {
    const ts = new Date().toISOString();
    console.log(`[${ts}] ${reasons.join(' | ')}`);
    console.log(`           ${fmtSnapshot(curr)}`);
    lastSnapshot = curr;
  }
}

function main() {
  console.log(`👀 Watching ${FILE} (poll every ${POLL_MS}ms)`);
  console.log(`   Triggers: new max total_ms · p95 ±${P95_DELTA_PCT}% · provider share ±${WIN_DELTA_PP}pp · every ${ROUND_EVERY} requests`);
  console.log('   Ctrl+C to stop.');
  console.log('');

  // Seed with existing data so first new record doesn't trigger every check
  const existing = readNew();
  if (existing.length) {
    records.push(...existing);
    lastSnapshot = snapshot();
    console.log(`[seed] loaded ${records.length} existing records`);
    console.log(`       ${fmtSnapshot(lastSnapshot)}`);
    console.log('');
  }

  setInterval(check, POLL_MS);
}

main();
