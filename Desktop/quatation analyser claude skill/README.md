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

3. Copy `.env.example` to `.env` and fill in the three required values:

   ```
   ORBIT_MCP_URL=https://your-orbit-mcp-endpoint
   ORBIT_MCP_TOKEN=your-token
   OPENROUTER_API_KEY=your-openrouter-key
   ```

4. Open `prompts.py` and replace the three `REPLACE_ME_*` placeholders with
   your real classifier criteria and four example comments (2 YES, 2 NO).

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
- `classifier.py` — OpenRouter yes/no classifier
- `config.py` — env loading + validation
- `prompts.py` — user-editable classifier criteria
