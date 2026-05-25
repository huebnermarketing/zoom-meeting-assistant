# Orbit Quotation Classifier — MVP Design Spec

**Date:** 2026-05-22
**Owner:** Jay Pandya (WLIQ)
**Status:** Draft — awaiting user review

---

## 1. Purpose

A standalone Python script that pulls all comments from a given Orbit project, asks a free OpenRouter LLM whether each comment is "quotation-related" (yes/no), and prints the matching comments at the end. MVP only — no further routing, no scheduling, no UI.

Downstream automation (forwarding "yes" comments to another system) is out of scope for this MVP. The script's only output is a printed list + a JSON file.

---

## 2. User-facing flow

```
$ python analyzer.py
Enter project ID: <user types ID>
Connecting to Orbit MCP...
Found N comments across M tasks.
Classifying...
Done. K quotation-related comments found.

1. [Task: Logo design]   Jane: "Can you share the latest quote?"
2. [Task: Website build] Bob:  "The quotation needs revision..."
...

Saved to quotation_comments.json
```

---

## 3. Architecture

### 3.1 File layout

```
quatation analyser claude skill/
├── analyzer.py              # entry point — interactive prompt, orchestrates the flow
├── orbit_client.py          # thin wrapper around the MCP SDK (list_tasks, list_comments)
├── classifier.py            # OpenRouter yes/no classifier
├── config.py                # loads .env, holds constants (model name, MCP URL)
├── .env.example             # template: ORBIT_MCP_URL, ORBIT_MCP_TOKEN, OPENROUTER_API_KEY
├── .gitignore               # ignore .env, quotation_comments.json, __pycache__
├── requirements.txt         # mcp, httpx, python-dotenv, pytest, pytest-mock, respx
├── README.md                # how to set up + run
├── tests/
│   ├── test_classifier.py
│   ├── test_orbit_client.py
│   ├── test_config.py
│   └── test_smoke.py        # opt-in end-to-end (real network)
└── docs/superpowers/specs/
    └── 2026-05-22-orbit-quotation-classifier-design.md
```

### 3.2 Module responsibilities

| Module | Responsibility | Depends on |
|---|---|---|
| `config.py` | Load `.env`, expose `ORBIT_MCP_URL`, `ORBIT_MCP_TOKEN`, `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `OUTPUT_FILE`. Raise a clear error if any required key is missing. | `python-dotenv` |
| `orbit_client.py` | Open and close the MCP session. Expose `list_tasks(project_id)` and `list_comments(task_id)` that return plain Python lists of dicts. Swallow per-task errors (log + skip). | `mcp`, `config` |
| `classifier.py` | One function: `is_quotation(comment_text: str) -> bool`. Calls OpenRouter, parses the one-word reply, returns `True`/`False`. Never raises — failures return `False` with a warning. | `httpx`, `config` |
| `analyzer.py` | The recipe. Prompt for project ID, call `orbit_client`, fan out to `classifier`, print + write JSON. No business logic here beyond glue. | `orbit_client`, `classifier`, `config` |

### 3.3 MCP connection (Approach A)

Use the official Anthropic MCP Python SDK (`pip install mcp`). The SDK handles JSON-RPC, the transport handshake, and tool discovery. Connection is via the MCP URL provided by the user (transport assumed to be streamable HTTP or SSE — the SDK auto-negotiates).

Inside `orbit_client.py`:

- A context-managed `ClientSession` wraps the connection.
- `list_tasks(project_id)` calls the Orbit MCP tool `get_project_task_list` and returns the parsed `tasks` array.
- `list_comments(task_id)` calls `list_task_comments` and returns the parsed `comments` array.
- Both functions normalize the MCP tool response into plain Python dicts with stable keys (`id`, `text`, `author`, `timestamp`, plus `task_id`/`task_name` on comments).

---

## 4. Data flow

```
1. Startup
   └─ load .env → ORBIT_MCP_URL, ORBIT_MCP_TOKEN, OPENROUTER_API_KEY
   └─ prompt: "Enter project ID:" → project_id

2. Connect to Orbit MCP
   └─ orbit_client.connect(url, token)        ← opens MCP session via SDK
   └─ on failure: print clear error, exit 1

3. Fetch all comments for the project
   └─ tasks = orbit_client.list_tasks(project_id)
   └─ for task in tasks:
        comments = orbit_client.list_comments(task.id)
        attach task context to each comment
        accumulate into one flat list
   └─ print: "Found N comments across M tasks"

4. Classify each comment
   └─ for comment in all_comments:
        if classifier.is_quotation(comment.text):
            keep it
   └─ no progress bar (under 50 comments, fast enough)

5. Output
   └─ pretty-print numbered list of "yes" comments to terminal
        format: [Task: <task name>] <author>: "<comment text>"
   └─ write quotation_comments.json
        schema: [{comment_id, task_id, task_name, author, text, timestamp}, ...]
   └─ if zero matches: still write [] to JSON, print "No quotation-related comments found."

6. Cleanup
   └─ close MCP session, exit 0
```

No state, no caching, no resume. Every run is fresh.

---

## 5. Classifier (LLM call)

### 5.1 Model

Default: `meta-llama/llama-3.3-70b-instruct:free` (OpenRouter free tier).
Stored as `OPENROUTER_MODEL` in `config.py` so it can be swapped without code changes.

### 5.2 API

OpenRouter's OpenAI-compatible `/chat/completions` endpoint via `httpx.post`. No SDK needed — one POST per comment.

- Endpoint: `https://openrouter.ai/api/v1/chat/completions`
- Headers: `Authorization: Bearer <OPENROUTER_API_KEY>`
- Body: `{ model, messages: [system, user], temperature: 0, max_tokens: 4 }`
- Timeout: 15s per call

### 5.3 Prompt shape

> **TO BE PROVIDED by user before implementation:** the exact definition of a "quotation comment" + 2 example YES comments + 2 example NO comments. These will be injected into the system prompt below.

```
System:
You are a strict binary classifier. Your only job is to decide whether a
project-management comment is about a quotation.

A "quotation comment" is: <USER-PROVIDED CRITERIA>

Examples of YES:
  - "<user example 1>"
  - "<user example 2>"

Examples of NO:
  - "<user example 1>"
  - "<user example 2>"

Reply with exactly one word: "yes" or "no". No punctuation. No explanation.

User:
<comment text>
```

### 5.4 Response parsing

- Strip whitespace, lowercase.
- If reply starts with `"yes"` → return `True`.
- If reply starts with `"no"` → return `False`.
- Anything else → log warning, return `False` (conservative: never falsely include a non-match).

### 5.5 Settings rationale

- `temperature: 0` — deterministic. Same input → same answer across runs.
- `max_tokens: 4` — model physically cannot ramble.
- One-word output — trivial to parse, minimal tokens.
- System prompt is identical for every comment, so cache-friendly.

---

## 6. Error handling

MVP bar: "doesn't crash silently," not "production-grade resilience."

| Failure | Behavior |
|---|---|
| `.env` missing required key | Print which key is missing, exit 1 *before* any network call |
| Project ID empty / whitespace | Re-prompt once, then exit 1 if still empty |
| MCP connection fails | Print URL (token redacted) + error, exit 1 |
| `list_tasks` fails | Print error, exit 1 (nothing else to do without tasks) |
| `list_comments` fails for one task | Log warning, skip that task, continue with the rest |
| OpenRouter call fails or times out | Log warning, treat as `"no"`, continue |
| OpenRouter returns malformed reply | Log warning, treat as `"no"`, continue |
| Zero "yes" matches | Still write `[]` to JSON, print "No quotation-related comments found." |

### Logging

- `print()` for user-visible status (progress + final summary).
- Python `logging` module for warnings — INFO to stdout, WARNING to stderr.
- No log files in MVP.
- API keys + MCP token never logged. MCP URL logged in full only on success path.

---

## 7. Testing

### 7.1 Unit tests (`pytest`, run with `pytest`)

| File | Coverage |
|---|---|
| `tests/test_classifier.py` | Mock `httpx` (via `respx`). Verify: `"yes"` → True, `"no"` → False, `"YES.\n"` → True (case/whitespace), malformed reply → False + warning, timeout → False + warning, HTTP error → False + warning. |
| `tests/test_orbit_client.py` | Mock the MCP `ClientSession`. Verify: `list_tasks` returns parsed list, `list_comments` returns parsed list with task context attached, an error in one `list_comments` call does not break iteration over other tasks. |
| `tests/test_config.py` | Verify `.env` loading: missing required key raises a clear `ConfigError` (or equivalent) before any other code runs. |

No tests on `analyzer.py` directly — it's the orchestrator and is exercised by the smoke test.

### 7.2 End-to-end smoke test (`tests/test_smoke.py`)

- Marked `@pytest.mark.smoke`. Opt-in via `pytest -m smoke`.
- Reads real `.env`. Reads `SMOKE_PROJECT_ID` env var. Skips if not set.
- Runs the full flow against real Orbit MCP + real OpenRouter.
- Asserts: script exits 0; `quotation_comments.json` is created; file is valid JSON; file content is a list.
- Does NOT assert specific comment contents (varies by project state).

### 7.3 Test dependencies

Added to `requirements.txt`: `pytest`, `pytest-mock`, `respx`.

### 7.4 Run shapes

- `pytest` — unit tests only (fast, no network).
- `pytest -m smoke` — smoke test only (needs real keys + `SMOKE_PROJECT_ID`).
- `pytest -m "not smoke" or smoke` (or `pytest --all` with a conftest flag) — everything.

---

## 8. Configuration

`.env` (gitignored) — user creates this from `.env.example`:

```
ORBIT_MCP_URL=https://<provided-by-user>
ORBIT_MCP_TOKEN=<provided-by-user>
OPENROUTER_API_KEY=<from openrouter.ai>
OPENROUTER_MODEL=meta-llama/llama-3.3-70b-instruct:free   # optional override
OUTPUT_FILE=quotation_comments.json                        # optional override
```

`SMOKE_PROJECT_ID` is set separately (not in `.env`) so it's never committed accidentally.

---

## 9. Out of scope (explicitly NOT in MVP)

- Caching or dedup across runs
- Concurrency / parallel classification (under 50 comments → sequential is fine)
- Posting results back to Orbit (no `add_task_comment` calls)
- Web UI, dashboard, or visualization
- Scheduler / recurring run
- Retry logic beyond "warn and continue"
- Multi-project batch processing
- Anything that requires the OpenRouter paid tier

---

## 10. Open items requiring user input before implementation

1. **Classifier criteria** — exact definition of a "quotation comment" + 2 YES examples + 2 NO examples (Section 5.3).
2. **Orbit MCP URL + auth token** — for `.env` (Section 8).
3. **OpenRouter API key** — for `.env` (Section 8).
4. **A test project ID** with a handful of comments to use for the smoke test.

Implementation will not start until items 1–3 are provided. Item 4 is needed before running the smoke test but not before writing code.
