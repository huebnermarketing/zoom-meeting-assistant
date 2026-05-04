/**
 * scripts/metrics-summary.ts
 *
 * Reads logs/provider-metrics.jsonl (the hedged-race telemetry log) and
 * prints a one-shot summary:
 *   - total requests
 *   - provider win counts and % (mini / nano)
 *   - TTFT stats:    avg, p50, p95, p99, max
 *   - Total latency: avg, p50, p95, p99, max
 *   - Worst 5 slowest requests by total_ms
 *
 * Run:  npm run metrics
 *       (or: npx tsx scripts/metrics-summary.ts [path/to/file.jsonl])
 */

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

interface MetricRecord {
  ts: string;
  winner: string;
  ttft_ms: number;
  ttft_from_race_start_ms: number;
  total_ms: number;
}

const DEFAULT_PATH = join(process.cwd(), 'logs/provider-metrics.jsonl');
const filePath = process.argv[2] ?? DEFAULT_PATH;

function loadRecords(path: string): MetricRecord[] {
  if (!existsSync(path)) {
    console.error(`❌ File not found: ${path}`);
    console.error('   Run an eval (npm run eval) or use the app to generate metrics first.');
    process.exit(1);
  }
  const raw = readFileSync(path, 'utf-8');
  const records: MetricRecord[] = [];
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      records.push(JSON.parse(trimmed));
    } catch {
      // skip malformed lines
    }
  }
  return records;
}

function percentile(xs: number[], p: number): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const i = Math.min(s.length - 1, Math.floor((p / 100) * s.length));
  return s[i];
}

function stats(label: string, xs: number[]): string {
  if (!xs.length) return `${label}: (no data)`;
  const sum = xs.reduce((a, b) => a + b, 0);
  const avg = sum / xs.length;
  const p50 = percentile(xs, 50);
  const p95 = percentile(xs, 95);
  const p99 = percentile(xs, 99);
  const max = Math.max(...xs);
  return [
    `${label}:`,
    `  avg=${avg.toFixed(0)}ms`,
    `  p50=${p50}ms`,
    `  p95=${p95}ms`,
    `  p99=${p99}ms`,
    `  max=${max}ms`,
  ].join('\n');
}

function pad(s: string, n: number): string {
  return s.length >= n ? s : s + ' '.repeat(n - s.length);
}

function main() {
  const records = loadRecords(filePath);

  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('📊 Provider Metrics Summary');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(`File:  ${filePath}`);
  console.log(`Total requests: ${records.length}`);
  if (!records.length) {
    console.log('\n(no records yet)');
    return;
  }
  const first = records[0]?.ts ?? 'unknown';
  const last = records[records.length - 1]?.ts ?? 'unknown';
  console.log(`Range: ${first}  →  ${last}`);
  console.log('');

  // Provider win counts
  const winners: Record<string, number> = {};
  for (const r of records) winners[r.winner] = (winners[r.winner] ?? 0) + 1;

  console.log('🏆 Provider win rates');
  console.log('─────────────────────────────────────────────────────────────────────');
  const sortedWinners = Object.entries(winners).sort((a, b) => b[1] - a[1]);
  const totalWins = records.length;
  for (const [name, count] of sortedWinners) {
    const pct = ((count / totalWins) * 100).toFixed(1);
    const bar = '█'.repeat(Math.round((count / totalWins) * 40));
    console.log(`  ${pad(name, 14)} ${pad(String(count), 5)} (${pad(pct + '%', 6)})  ${bar}`);
  }
  console.log('');

  // Latency stats
  const ttftRace = records.map((r) => r.ttft_from_race_start_ms);
  const totals = records.map((r) => r.total_ms);
  console.log('⏱  Time-to-first-token (from race start)');
  console.log('─────────────────────────────────────────────────────────────────────');
  console.log(stats('  TTFT', ttftRace));
  console.log('');
  console.log('⏱  Total request time');
  console.log('─────────────────────────────────────────────────────────────────────');
  console.log(stats('  Total', totals));
  console.log('');

  // Per-provider stats
  console.log('📈 Per-provider TTFT (when this provider won)');
  console.log('─────────────────────────────────────────────────────────────────────');
  for (const [name] of sortedWinners) {
    const winnerTtfts = records.filter((r) => r.winner === name).map((r) => r.ttft_from_race_start_ms);
    if (!winnerTtfts.length) continue;
    const avg = (winnerTtfts.reduce((a, b) => a + b, 0) / winnerTtfts.length).toFixed(0);
    const p50 = percentile(winnerTtfts, 50);
    const p95 = percentile(winnerTtfts, 95);
    console.log(`  ${pad(name, 14)} avg=${pad(avg + 'ms', 8)}  p50=${pad(p50 + 'ms', 8)}  p95=${pad(p95 + 'ms', 8)}  n=${winnerTtfts.length}`);
  }
  console.log('');

  // Worst 5
  console.log('🐢 Worst 5 requests by total time');
  console.log('─────────────────────────────────────────────────────────────────────');
  const worst = [...records].sort((a, b) => b.total_ms - a.total_ms).slice(0, 5);
  console.log(`  ${pad('timestamp', 26)} ${pad('winner', 14)} ${pad('TTFT', 10)} ${pad('total', 10)}`);
  for (const r of worst) {
    console.log(
      `  ${pad(r.ts, 26)} ${pad(r.winner, 14)} ${pad(r.ttft_from_race_start_ms + 'ms', 10)} ${pad(r.total_ms + 'ms', 10)}`
    );
  }
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
}

main();
