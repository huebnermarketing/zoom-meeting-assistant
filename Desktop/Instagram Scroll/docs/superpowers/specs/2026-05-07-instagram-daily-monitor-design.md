# Instagram Daily Monitor — Design Spec

**Date:** 2026-05-07
**Owner:** Jay Pandya
**Runtime:** Trigger.dev (TypeScript, SDK v4)

---

## Goal

Every morning at 6am IST, scrape a configured list of Instagram profiles for posts and reels uploaded in the last 24 hours, and append each new item as a row in a Google Sheet. Fully unattended; no human input per run.

## Non-goals

- No webhook / on-demand trigger (cron-only).
- No browser automation (Apify replaces Playwright).
- No deduplication across runs (plain append; same post seen on two runs writes two rows — acceptable for history tracking).
- No alerting beyond the Sheet write (no Slack, email, etc.).
- No carousel image extraction beyond the cover thumbnail.
- No multi-user / per-account isolation — all configured usernames belong to the same operator.

## High-level flow

```
Trigger.dev cron (00:30 UTC = 6am IST)
        ↓
src/trigger/instagram-monitor/check-reels.ts (schedules.task)
        ↓
1. Read & validate env vars (APIFY_TOKEN, IG_USERNAMES, sheet config)
2. Parse IG_USERNAMES (comma-separated → string[])
3. Call Apify actor "apify/instagram-scraper" with directUrls array
4. Validate response with Zod
5. Filter posts where (now - timestamp) <= 25 hours
6. Map to row format
7. Append rows to Google Sheet via googleapis SDK
8. Return summary { scanned, newPosts, perUser }
```

The 25-hour lookback (vs 24-hour stated requirement) is per CLAUDE.md guidance: when polling on a schedule, set the lookback slightly larger than the cron interval to avoid missing items at run boundaries (e.g., if a run is delayed by minutes).

## Architecture

Single Trigger.dev `schedules.task` with helper modules. We do **not** use the orchestrator+processor pattern because:

- Apify's `apify/instagram-scraper` accepts an array of profile URLs in one actor run.
- Apify is billed per actor run, not per username — fanning out one trigger per username would multiply cost ~Nx with no reliability gain.
- All usernames belong to the same operator; there is no need for per-user isolation, retry, or independent failure handling.

If a single user's profile fails inside the Apify run, Apify reports it inside the result set; we log it and continue with the rest. If the entire Apify call fails, Trigger.dev retries the whole task per the configured retry policy.

## File layout

```
src/
  trigger/
    instagram-monitor/
      check-reels.ts        ← the only registered task; schedules.task with cron
  lib/
    apify-client.ts         ← thin wrapper around apify-client SDK; runs the actor and returns parsed posts
    google-sheets.ts        ← thin wrapper for appending rows via googleapis
    schemas.ts              ← Zod schemas for Apify response items and the row record
    env.ts                  ← reads + validates required env vars at task start
```

Each lib module has a single responsibility, communicates via plain TypeScript types, and can be unit-tested independently.

## Data flow & types

```ts
// schemas.ts
const ApifyPostSchema = z.object({
  id: z.string(),
  shortCode: z.string(),
  type: z.enum(["Image", "Video", "Sidecar"]), // Sidecar = carousel
  productType: z.string().optional(),           // "clips" indicates a reel
  caption: z.string().nullable(),
  url: z.string().url(),
  timestamp: z.string(),                        // ISO timestamp from Apify
  likesCount: z.number().nullable(),
  commentsCount: z.number().nullable(),
  videoUrl: z.string().url().optional(),
  displayUrl: z.string().url(),
  ownerUsername: z.string(),
});

type SheetRow = {
  scraped_at: string;       // run start ISO
  username: string;
  post_id: string;
  post_url: string;
  type: "reel" | "post" | "carousel";
  caption: string;          // truncated to 500 chars
  posted_at: string;        // ISO from Apify
  likes: number | null;
  comments: number | null;
  video_url: string;        // empty string if not a video
  thumbnail_url: string;
};
```

Type derivation:
- `type` = `"reel"` if `productType === "clips"`, else `"carousel"` if `type === "Sidecar"`, else `"post"`.
- `caption` truncated to 500 chars (longer captions bloat the Sheet and Google Sheets has a per-cell character cap).

## Google Sheet schema

One Sheet, one tab (configurable name), append-only. Header row created manually by the user once; the task only appends data rows.

| Column | Type | Source |
|---|---|---|
| `scraped_at` | ISO string | Run start timestamp |
| `username` | string | Configured IG_USERNAMES entry |
| `post_id` | string | Apify `id` |
| `post_url` | string | Apify `url` |
| `type` | enum | derived (see above) |
| `caption` | string | first 500 chars of Apify `caption` |
| `posted_at` | ISO string | Apify `timestamp` |
| `likes` | number | Apify `likesCount` |
| `comments` | number | Apify `commentsCount` |
| `video_url` | string | Apify `videoUrl` if present |
| `thumbnail_url` | string | Apify `displayUrl` |

## Schedule

```
cron: "30 0 * * *"   // 00:30 UTC = 06:00 IST
```

## Env vars

All loaded via `src/lib/env.ts`, validated at task start with a clear error message on missing values. Per CLAUDE.md security rules: never log values, never hardcode, always validate.

| Var | Purpose | Source |
|---|---|---|
| `APIFY_TOKEN` | Authenticates Apify API calls | apify.com → Settings → Integrations |
| `IG_USERNAMES` | Comma-separated list of IG handles to monitor | Operator-defined |
| `GOOGLE_SHEETS_SPREADSHEET_ID` | Target spreadsheet | URL of the Sheet |
| `GOOGLE_SHEETS_TAB_NAME` | Tab to append to (e.g., `Reels`) | Operator-defined |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | Service account credentials, full JSON serialized as a single string | Google Cloud Console → IAM → Service Accounts → Keys |

The service account email must be granted Editor access on the target Sheet.

## Error handling

| Failure mode | Behavior |
|---|---|
| Missing env var | Throw at task start with `"<VAR> is not set"` — fails fast, clear message |
| Apify call throws | Re-throw → Trigger.dev retries with exponential backoff (maxAttempts: 3, factor: 2, min 5s, max 30s) |
| Apify returns malformed item | Skip that item, log warning with username; continue processing the rest. Do NOT fail the whole run for one bad item. |
| Apify returns zero posts in 24h | Log info, exit cleanly, no Sheet write |
| Google Sheets write fails | Re-throw → Trigger.dev retries. (Apify scrape is the expensive part; we don't want to lose results to a transient Sheets blip.) |
| Per-username scrape failure inside Apify result | Log warning; continue with the rest |

Logging uses Trigger.dev's built-in logger (no `console.log` per CLAUDE.md). API keys never logged; if any masking is needed, show first 8 chars only.

## Retry config

```ts
retry: {
  maxAttempts: 3,
  factor: 2,
  minTimeoutInMs: 5_000,
  maxTimeoutInMs: 30_000,
}
```

## Dependencies

```
apify-client       — official Apify SDK
googleapis         — official Google APIs SDK (used for Sheets)
zod                — schema validation (already implied by trigger-ref examples)
@trigger.dev/sdk   — already in project
```

## Out of scope (explicitly deferred)

- Webhook / on-demand trigger
- Multiple operators / multi-tenant config
- Slack / email alerting
- Cross-run dedup
- Reading usernames from the Sheet itself (env var only)
- Storing full carousel image set
- Engagement-rate calculations or analytics derivations

## Open assumptions to confirm during implementation

- Apify actor `apify/instagram-scraper` is the correct choice (the operator chose Apify; the specific actor slug should be verified against the latest Apify Store at build time — actor names occasionally change).
- The Sheet header row exists before the first run (operator creates it manually, matching the columns above).
- The service account has been granted Editor access on the target Sheet (operator configures this once; the task will fail with a clear permission error if not).
