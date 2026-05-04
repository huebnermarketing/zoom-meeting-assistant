/**
 * test-models.ts
 *
 * Lists which OpenAI models are accessible with the configured API key.
 * Highlights the four model names suggestion-engine.ts currently sends:
 *   - gpt-5.4-mini   (primary, expandQuery, rerankChunks, assistants)
 *   - gpt-5.4-nano   (fallback 1)
 *
 * Run:
 *   OPENAI_API_KEY=sk-... npx tsx scripts/test-models.ts
 */

import OpenAI from 'openai';

const KEY = process.env.OPENAI_API_KEY;

if (!KEY) {
  console.error('❌ OPENAI_API_KEY env var is not set.');
  console.error('   Set it before running, e.g.:');
  console.error('     OPENAI_API_KEY=sk-... npx tsx scripts/test-models.ts');
  process.exit(1);
}

const MODELS_USED_IN_APP = [
  'gpt-5.4-mini',
  'gpt-5.4-nano',
];

async function main() {
  const client = new OpenAI({ apiKey: KEY });

  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('🔍 Listing models accessible to this API key…');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

  let list;
  try {
    list = await client.models.list();
  } catch (err: any) {
    console.error('❌ Failed to fetch /v1/models:', err.message);
    if (err.status) console.error('   HTTP status:', err.status);
    process.exit(1);
  }

  const ids = list.data.map((m) => m.id).sort();

  // Group by family for readability
  const groups: Record<string, string[]> = {};
  for (const id of ids) {
    const family = id.split(/[-:]/)[0]; // gpt, o1, dall, whisper, tts, text, etc.
    (groups[family] ??= []).push(id);
  }

  console.log(`\n✅ ${ids.length} model IDs returned by the API.\n`);
  for (const [family, members] of Object.entries(groups).sort()) {
    console.log(`── ${family.toUpperCase()} (${members.length})`);
    for (const id of members) console.log(`   • ${id}`);
    console.log('');
  }

  // Verify each model the app uses
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('🎯 Cross-check against models referenced by suggestion-engine.ts');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

  const set = new Set(ids);
  for (const m of MODELS_USED_IN_APP) {
    if (set.has(m)) {
      console.log(`   ✅ ${m}  → accessible`);
    } else {
      console.log(`   ❌ ${m}  → NOT in your account's model list`);
    }
  }

  console.log('');
  console.log('Tip: any "❌ NOT in your account\'s model list" entry will hard-fail');
  console.log('     on the next API call. Replace with a real model id from the list above.');
}

main().catch((err) => {
  console.error('❌ Unexpected error:', err);
  process.exit(1);
});
