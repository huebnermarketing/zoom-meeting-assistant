# Orbit Quotation Classifier

Pulls all comments from an Orbit project via MCP, asks a free OpenRouter LLM
whether each comment is quotation-related, and prints/saves the matches.

## Setup

1. Create and activate a virtual environment:

   ```bash
   python -m venv .venv
   # Windows PowerShell:
   .\.venv\Scripts\Activate.ps1
   # macOS / Linux:
   source .venv/bin/activate
   ```

2. Install dependencies:

   ```bash
   pip install -r requirements.txt
   ```

3. Copy `.env.example` to `.env` and fill in the two required values:

   ```
   ORBIT_MCP_URL=https://orbitmcp-dev.whitelabeliq.net/mcp/orbit
   OPENROUTER_API_KEY=your-openrouter-key
   ```

   (No Orbit auth token is needed in `.env` — the script uses OAuth and
   handles the flow interactively on first run.)

4. Open `prompts.py` and replace the three `REPLACE_ME_*` placeholders with
   your real classifier criteria and four example comments (2 YES, 2 NO).

## Authentication (first run only)

On the first run, the script opens your default browser to authenticate
against the Orbit MCP server. After you complete the login, the browser
redirects to `http://localhost:8765/callback` (handled by a one-shot local
HTTP server the script starts), the access + refresh tokens are saved to
`.orbit_oauth_cache.json` (gitignored), and the script proceeds.

Subsequent runs reuse the cached tokens. If the refresh token expires, the
browser flow runs again automatically. Delete `.orbit_oauth_cache.json` to
force a re-auth (e.g., to switch accounts).

## Run

```bash
python analyzer.py
```

You'll be prompted for a project ID. The script prints progress, lists the
quotation-related comments, and writes them to `quotation_comments.json`.

## Tests

```bash
pytest                  # unit tests (fast, no network)
pytest -m smoke         # end-to-end against real Orbit + OpenRouter
                        # requires SMOKE_PROJECT_ID env var
```

## Files

- `analyzer.py` — entry point
- `orbit_client.py` — MCP wrapper for Orbit
- `oauth_helper.py` — OAuth 2.1 + PKCE flow and token cache
- `classifier.py` — OpenRouter yes/no classifier
- `config.py` — env loading + validation
- `prompts.py` — user-editable classifier criteria
