# Orbit Quotation Classifier Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a standalone Python MVP that pulls comments from an Orbit project via MCP, classifies each with a free OpenRouter LLM (yes/no on whether it's quotation-related), and prints/saves the matches.

**Architecture:** Four flat Python modules — `config.py` (env loading + validation), `orbit_client.py` (async MCP wrapper around Orbit), `classifier.py` (sync OpenRouter call per comment), `analyzer.py` (orchestrator with interactive prompt). MCP work happens inside one `asyncio.run(...)` boundary; classification is sync since the dataset is small (<50 comments). TDD: every module has unit tests with mocked I/O, plus one opt-in end-to-end smoke test against real services.

**Tech Stack:** Python 3.10+, `mcp` (Anthropic MCP SDK), `httpx`, `python-dotenv`, `pytest`, `pytest-asyncio`, `pytest-mock`, `respx`.

**Spec:** [docs/superpowers/specs/2026-05-22-orbit-quotation-classifier-design.md](../specs/2026-05-22-orbit-quotation-classifier-design.md)

---

## File Structure

| File | Purpose | Created in |
|---|---|---|
| `requirements.txt` | Pinned dependencies | Task 1 |
| `.env.example` | Template for required env vars | Task 1 |
| `.gitignore` | Ignore `.env`, output JSON, caches | Task 1 |
| `pytest.ini` | Asyncio mode + `smoke` marker | Task 1 |
| `prompts.py` | Classifier criteria + few-shot examples (user-editable) | Task 1 |
| `tests/__init__.py` | Mark tests dir as package | Task 1 |
| `config.py` | Load `.env`, expose constants, validate at startup | Task 2 |
| `tests/test_config.py` | Unit tests for config loading + validation | Task 2 |
| `classifier.py` | `is_quotation(text) -> bool` via OpenRouter | Task 3 |
| `tests/test_classifier.py` | Unit tests w/ `respx` for all reply shapes + errors | Task 3 |
| `orbit_client.py` | Async MCP wrapper: `fetch_all_comments(project_id)` | Task 4 |
| `tests/test_orbit_client.py` | Unit tests w/ mocked `ClientSession` | Task 4 |
| `analyzer.py` | Entry point: prompt, orchestrate, print, save | Task 5 |
| `README.md` | Setup + run instructions | Task 6 |
| `tests/test_smoke.py` | Opt-in end-to-end against real services | Task 7 |

Each module has one responsibility. `analyzer.py` is glue only — no business logic — so it has no unit tests (it is exercised by the smoke test).

---

## Task 1: Project skeleton & dependencies

**Files:**
- Create: `requirements.txt`
- Create: `.gitignore`
- Create: `.env.example`
- Create: `pytest.ini`
- Create: `prompts.py`
- Create: `tests/__init__.py`

- [ ] **Step 1: Create a virtual environment**

Run (from the project root `c:\Users\Jay Pandya\Desktop\quatation analyser claude skill`):

```bash
python -m venv .venv
```

On Windows PowerShell, activate it:

```powershell
.\.venv\Scripts\Activate.ps1
```

Expected: prompt now shows `(.venv)`.

- [ ] **Step 2: Create `requirements.txt`**

```
mcp>=1.0.0
httpx>=0.27.0
python-dotenv>=1.0.0
pytest>=8.0.0
pytest-asyncio>=0.23.0
pytest-mock>=3.12.0
respx>=0.21.0
```

- [ ] **Step 3: Install dependencies**

Run:

```bash
pip install -r requirements.txt
```

Expected: all packages install without error.

- [ ] **Step 4: Create `.gitignore`**

```
.venv/
.env
quotation_comments.json
__pycache__/
.pytest_cache/
*.pyc
```

- [ ] **Step 5: Create `.env.example`**

```
# Orbit MCP server (user provides URL + token)
ORBIT_MCP_URL=https://example.invalid/mcp
ORBIT_MCP_TOKEN=replace_me

# OpenRouter API key (from openrouter.ai/keys)
OPENROUTER_API_KEY=replace_me

# Optional overrides — defaults shown
OPENROUTER_MODEL=meta-llama/llama-3.3-70b-instruct:free
OUTPUT_FILE=quotation_comments.json
```

- [ ] **Step 6: Create `pytest.ini`**

```ini
[pytest]
asyncio_mode = auto
markers =
    smoke: end-to-end test that hits real Orbit + OpenRouter (opt-in via `pytest -m smoke`)
addopts = -m "not smoke"
```

The `addopts` line means `pytest` (no args) skips the smoke test by default; `pytest -m smoke` runs only it.

- [ ] **Step 7: Create `prompts.py`**

This is the user-editable file. The two placeholders MUST be replaced before the script can run; `config.py` will validate this in Task 2.

```python
"""Prompt configuration for the quotation classifier.

EDIT THE TWO CONSTANTS BELOW BEFORE RUNNING THE SCRIPT.
"""

# One or two sentences describing what makes a comment "quotation-related".
# Example: "A comment about pricing, cost estimates, proposal amounts, quote
# approvals, or quote revisions. Generic 'quote' (as in a citation) does NOT count."
QUOTATION_CRITERIA = "REPLACE_ME_WITH_REAL_CRITERIA"

# Two example YES comments and two example NO comments (used as few-shot examples).
EXAMPLES_YES = [
    "REPLACE_ME_WITH_YES_EXAMPLE_1",
    "REPLACE_ME_WITH_YES_EXAMPLE_2",
]
EXAMPLES_NO = [
    "REPLACE_ME_WITH_NO_EXAMPLE_1",
    "REPLACE_ME_WITH_NO_EXAMPLE_2",
]


def build_system_prompt() -> str:
    """Assemble the classifier system prompt from the constants above."""
    yes_lines = "\n".join(f'  - "{ex}"' for ex in EXAMPLES_YES)
    no_lines = "\n".join(f'  - "{ex}"' for ex in EXAMPLES_NO)
    return (
        "You are a strict binary classifier. Your only job is to decide whether a "
        "project-management comment is about a quotation.\n\n"
        f"A \"quotation comment\" is: {QUOTATION_CRITERIA}\n\n"
        f"Examples of YES:\n{yes_lines}\n\n"
        f"Examples of NO:\n{no_lines}\n\n"
        "Reply with exactly one word: \"yes\" or \"no\". "
        "No punctuation. No explanation."
    )
```

- [ ] **Step 8: Create `tests/__init__.py`**

Empty file — marks `tests/` as a package.

- [ ] **Step 9: Verify pytest runs (zero tests is OK)**

Run:

```bash
pytest
```

Expected: `no tests ran in 0.XXs` — confirms pytest + asyncio plugin are installed correctly.

- [ ] **Step 10: Commit**

```bash
git add requirements.txt .gitignore .env.example pytest.ini prompts.py tests/__init__.py
git commit -m "chore: scaffold orbit quotation classifier project"
```

---

## Task 2: `config.py` with tests (TDD)

**Files:**
- Create: `tests/test_config.py`
- Create: `config.py`

- [ ] **Step 1: Write the failing test for missing-key behavior**

Create `tests/test_config.py`:

```python
import importlib
import sys

import pytest


def _reload_config(monkeypatch, **env):
    """Reload config.py with a fresh environment for isolation."""
    for k in ["ORBIT_MCP_URL", "ORBIT_MCP_TOKEN", "OPENROUTER_API_KEY",
              "OPENROUTER_MODEL", "OUTPUT_FILE"]:
        monkeypatch.delenv(k, raising=False)
    for k, v in env.items():
        monkeypatch.setenv(k, v)
    # Prevent .env file from being read during tests
    monkeypatch.setenv("DOTENV_DISABLE", "1")
    sys.modules.pop("config", None)
    return importlib.import_module("config")


def test_missing_orbit_url_raises(monkeypatch):
    with pytest.raises(RuntimeError, match="ORBIT_MCP_URL"):
        _reload_config(
            monkeypatch,
            ORBIT_MCP_TOKEN="t",
            OPENROUTER_API_KEY="k",
        ).load_config()


def test_missing_orbit_token_raises(monkeypatch):
    with pytest.raises(RuntimeError, match="ORBIT_MCP_TOKEN"):
        _reload_config(
            monkeypatch,
            ORBIT_MCP_URL="u",
            OPENROUTER_API_KEY="k",
        ).load_config()


def test_missing_openrouter_key_raises(monkeypatch):
    with pytest.raises(RuntimeError, match="OPENROUTER_API_KEY"):
        _reload_config(
            monkeypatch,
            ORBIT_MCP_URL="u",
            ORBIT_MCP_TOKEN="t",
        ).load_config()
```

- [ ] **Step 2: Run tests to verify they fail**

Run:

```bash
pytest tests/test_config.py -v
```

Expected: 3 FAILED (`ModuleNotFoundError: No module named 'config'`).

- [ ] **Step 3: Write minimal `config.py` to make missing-key tests pass**

Create `config.py`:

```python
"""Load and validate configuration from environment / .env file."""

import os
from dataclasses import dataclass

from dotenv import load_dotenv

REQUIRED_KEYS = ["ORBIT_MCP_URL", "ORBIT_MCP_TOKEN", "OPENROUTER_API_KEY"]

DEFAULT_MODEL = "meta-llama/llama-3.3-70b-instruct:free"
DEFAULT_OUTPUT_FILE = "quotation_comments.json"


@dataclass(frozen=True)
class Config:
    orbit_mcp_url: str
    orbit_mcp_token: str
    openrouter_api_key: str
    openrouter_model: str
    output_file: str


def load_config() -> Config:
    """Read env vars (and .env), validate required keys, return Config."""
    if not os.environ.get("DOTENV_DISABLE"):
        load_dotenv()

    missing = [k for k in REQUIRED_KEYS if not os.environ.get(k)]
    if missing:
        raise RuntimeError(
            f"Missing required environment variable(s): {', '.join(missing)}. "
            f"Copy .env.example to .env and fill them in."
        )

    return Config(
        orbit_mcp_url=os.environ["ORBIT_MCP_URL"],
        orbit_mcp_token=os.environ["ORBIT_MCP_TOKEN"],
        openrouter_api_key=os.environ["OPENROUTER_API_KEY"],
        openrouter_model=os.environ.get("OPENROUTER_MODEL", DEFAULT_MODEL),
        output_file=os.environ.get("OUTPUT_FILE", DEFAULT_OUTPUT_FILE),
    )
```

- [ ] **Step 4: Run tests to verify they pass**

Run:

```bash
pytest tests/test_config.py -v
```

Expected: 3 PASSED.

- [ ] **Step 5: Add failing test for placeholder-criteria detection**

Append to `tests/test_config.py`:

```python
def test_unedited_prompt_criteria_raises(monkeypatch):
    cfg_module = _reload_config(
        monkeypatch,
        ORBIT_MCP_URL="u",
        ORBIT_MCP_TOKEN="t",
        OPENROUTER_API_KEY="k",
    )
    # load_config() should succeed; validate_prompts() should fail
    cfg_module.load_config()
    with pytest.raises(RuntimeError, match="QUOTATION_CRITERIA"):
        cfg_module.validate_prompts()


def test_filled_prompts_pass(monkeypatch):
    cfg_module = _reload_config(
        monkeypatch,
        ORBIT_MCP_URL="u",
        ORBIT_MCP_TOKEN="t",
        OPENROUTER_API_KEY="k",
    )
    # Patch the prompts module so the placeholder check passes
    import prompts
    monkeypatch.setattr(prompts, "QUOTATION_CRITERIA", "real criteria")
    monkeypatch.setattr(prompts, "EXAMPLES_YES", ["a", "b"])
    monkeypatch.setattr(prompts, "EXAMPLES_NO", ["c", "d"])
    cfg_module.validate_prompts()  # should not raise
```

- [ ] **Step 6: Run tests to verify the new ones fail**

Run:

```bash
pytest tests/test_config.py -v
```

Expected: the 2 new tests FAIL (`AttributeError: module 'config' has no attribute 'validate_prompts'`).

- [ ] **Step 7: Implement `validate_prompts()` in `config.py`**

Append to `config.py`:

```python
def validate_prompts() -> None:
    """Ensure the user has replaced the placeholder text in prompts.py."""
    import prompts

    if "REPLACE_ME" in prompts.QUOTATION_CRITERIA:
        raise RuntimeError(
            "QUOTATION_CRITERIA in prompts.py still has placeholder text. "
            "Edit prompts.py and replace it with your real criteria."
        )
    if any("REPLACE_ME" in ex for ex in prompts.EXAMPLES_YES):
        raise RuntimeError(
            "EXAMPLES_YES in prompts.py still has placeholder text. "
            "Edit prompts.py and replace with real example comments."
        )
    if any("REPLACE_ME" in ex for ex in prompts.EXAMPLES_NO):
        raise RuntimeError(
            "EXAMPLES_NO in prompts.py still has placeholder text. "
            "Edit prompts.py and replace with real example comments."
        )
```

- [ ] **Step 8: Run all config tests**

Run:

```bash
pytest tests/test_config.py -v
```

Expected: 5 PASSED.

- [ ] **Step 9: Commit**

```bash
git add config.py tests/test_config.py
git commit -m "feat(config): add env loader + prompts validation with tests"
```

---

## Task 3: `classifier.py` with tests (TDD)

**Files:**
- Create: `tests/test_classifier.py`
- Create: `classifier.py`

- [ ] **Step 1: Write the failing test for a "yes" reply**

Create `tests/test_classifier.py`:

```python
import httpx
import pytest
import respx

import classifier
from config import Config


def _cfg():
    return Config(
        orbit_mcp_url="u",
        orbit_mcp_token="t",
        openrouter_api_key="fake-key",
        openrouter_model="test-model",
        output_file="out.json",
    )


@respx.mock
def test_yes_reply_returns_true():
    respx.post("https://openrouter.ai/api/v1/chat/completions").mock(
        return_value=httpx.Response(
            200,
            json={"choices": [{"message": {"content": "yes"}}]},
        )
    )
    assert classifier.is_quotation("any text", _cfg()) is True
```

- [ ] **Step 2: Run test to verify it fails**

Run:

```bash
pytest tests/test_classifier.py -v
```

Expected: FAIL (`ModuleNotFoundError: No module named 'classifier'`).

- [ ] **Step 3: Write minimal `classifier.py`**

Create `classifier.py`:

```python
"""Classify a single comment as quotation-related (True) or not (False)."""

import logging

import httpx

from config import Config
from prompts import build_system_prompt

logger = logging.getLogger(__name__)

OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"
TIMEOUT_SECONDS = 15.0


def is_quotation(comment_text: str, cfg: Config) -> bool:
    """Return True iff the LLM classifies the comment as quotation-related.

    Never raises. Any failure (timeout, HTTP error, malformed reply) is logged
    as a warning and returns False (conservative: do not pollute output).
    """
    try:
        response = httpx.post(
            OPENROUTER_URL,
            headers={
                "Authorization": f"Bearer {cfg.openrouter_api_key}",
                "Content-Type": "application/json",
            },
            json={
                "model": cfg.openrouter_model,
                "messages": [
                    {"role": "system", "content": build_system_prompt()},
                    {"role": "user", "content": comment_text},
                ],
                "temperature": 0,
                "max_tokens": 4,
            },
            timeout=TIMEOUT_SECONDS,
        )
        response.raise_for_status()
        reply = response.json()["choices"][0]["message"]["content"]
    except httpx.TimeoutException:
        logger.warning("Classifier timed out; treating as 'no'.")
        return False
    except httpx.HTTPError as exc:
        logger.warning("Classifier HTTP error: %s; treating as 'no'.", exc)
        return False
    except (KeyError, IndexError, ValueError) as exc:
        logger.warning("Classifier returned unparseable response: %s; treating as 'no'.", exc)
        return False

    normalized = reply.strip().lower()
    if normalized.startswith("yes"):
        return True
    if normalized.startswith("no"):
        return False
    logger.warning("Classifier returned unexpected reply %r; treating as 'no'.", reply)
    return False
```

- [ ] **Step 4: Run test to verify it passes**

Run:

```bash
pytest tests/test_classifier.py -v
```

Expected: PASS.

- [ ] **Step 5: Add the remaining classifier tests**

Append to `tests/test_classifier.py`:

```python
@respx.mock
def test_no_reply_returns_false():
    respx.post(OPENROUTER_URL := "https://openrouter.ai/api/v1/chat/completions").mock(
        return_value=httpx.Response(
            200,
            json={"choices": [{"message": {"content": "no"}}]},
        )
    )
    assert classifier.is_quotation("any text", _cfg()) is False


@respx.mock
def test_yes_with_whitespace_and_case_returns_true():
    respx.post("https://openrouter.ai/api/v1/chat/completions").mock(
        return_value=httpx.Response(
            200,
            json={"choices": [{"message": {"content": "  YES.\n"}}]},
        )
    )
    assert classifier.is_quotation("any text", _cfg()) is True


@respx.mock
def test_malformed_reply_returns_false(caplog):
    respx.post("https://openrouter.ai/api/v1/chat/completions").mock(
        return_value=httpx.Response(
            200,
            json={"choices": [{"message": {"content": "maybe?"}}]},
        )
    )
    with caplog.at_level("WARNING"):
        assert classifier.is_quotation("any text", _cfg()) is False
    assert any("unexpected reply" in rec.message for rec in caplog.records)


@respx.mock
def test_timeout_returns_false(caplog):
    respx.post("https://openrouter.ai/api/v1/chat/completions").mock(
        side_effect=httpx.TimeoutException("timed out")
    )
    with caplog.at_level("WARNING"):
        assert classifier.is_quotation("any text", _cfg()) is False
    assert any("timed out" in rec.message for rec in caplog.records)


@respx.mock
def test_http_error_returns_false(caplog):
    respx.post("https://openrouter.ai/api/v1/chat/completions").mock(
        return_value=httpx.Response(500, json={"error": "server error"})
    )
    with caplog.at_level("WARNING"):
        assert classifier.is_quotation("any text", _cfg()) is False
    assert any("HTTP error" in rec.message for rec in caplog.records)


@respx.mock
def test_unparseable_json_shape_returns_false(caplog):
    respx.post("https://openrouter.ai/api/v1/chat/completions").mock(
        return_value=httpx.Response(200, json={"unexpected": "shape"})
    )
    with caplog.at_level("WARNING"):
        assert classifier.is_quotation("any text", _cfg()) is False
    assert any("unparseable" in rec.message for rec in caplog.records)
```

- [ ] **Step 6: Run all classifier tests**

Run:

```bash
pytest tests/test_classifier.py -v
```

Expected: 6 PASSED.

- [ ] **Step 7: Commit**

```bash
git add classifier.py tests/test_classifier.py
git commit -m "feat(classifier): add OpenRouter yes/no classifier with full error-path tests"
```

---

## Task 4: `orbit_client.py` with tests (TDD)

**Files:**
- Create: `tests/test_orbit_client.py`
- Create: `orbit_client.py`

The MCP SDK is async. Tests use `pytest-asyncio` (auto-mode is set in `pytest.ini`).

We mock at the `ClientSession.call_tool` level by patching `orbit_client._open_session` to yield a fake session. This keeps the test focused on our logic, not on MCP transport details.

- [ ] **Step 1: Write the failing test for `fetch_all_comments`**

Create `tests/test_orbit_client.py`:

```python
import json
from contextlib import asynccontextmanager
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

import orbit_client
from config import Config


def _cfg():
    return Config(
        orbit_mcp_url="https://example.invalid/mcp",
        orbit_mcp_token="fake-token",
        openrouter_api_key="k",
        openrouter_model="m",
        output_file="o.json",
    )


def _tool_result(payload):
    """Mimic a CallToolResult: .content[0].text holds a JSON string."""
    return SimpleNamespace(content=[SimpleNamespace(text=json.dumps(payload))])


@pytest.fixture
def fake_session():
    """A fake MCP ClientSession with a programmable call_tool."""
    session = SimpleNamespace()
    session.call_tool = AsyncMock()
    session.initialize = AsyncMock()
    return session


@pytest.fixture(autouse=True)
def patch_open_session(monkeypatch, fake_session):
    """Replace _open_session with one that yields our fake."""

    @asynccontextmanager
    async def fake_open(_url, _token):
        yield fake_session

    monkeypatch.setattr(orbit_client, "_open_session", fake_open)
    return fake_session


async def test_fetch_all_comments_flattens_across_tasks(fake_session):
    # First call: get_project_task_list returns 2 tasks.
    # Next 2 calls: list_task_comments for each task.
    fake_session.call_tool.side_effect = [
        _tool_result({"tasks": [
            {"id": "t1", "name": "Logo design"},
            {"id": "t2", "name": "Website build"},
        ]}),
        _tool_result({"comments": [
            {"id": "c1", "text": "Need a quote", "author": "Jane", "created_at": "2026-05-20"},
        ]}),
        _tool_result({"comments": [
            {"id": "c2", "text": "Looks good", "author": "Bob", "created_at": "2026-05-21"},
            {"id": "c3", "text": "Pricing?", "author": "Sue", "created_at": "2026-05-22"},
        ]}),
    ]

    comments = await orbit_client.fetch_all_comments("proj-1", _cfg())

    assert len(comments) == 3
    assert comments[0]["task_id"] == "t1"
    assert comments[0]["task_name"] == "Logo design"
    assert comments[0]["text"] == "Need a quote"
    assert comments[2]["task_id"] == "t2"
    assert comments[2]["text"] == "Pricing?"
```

- [ ] **Step 2: Run test to verify it fails**

Run:

```bash
pytest tests/test_orbit_client.py -v
```

Expected: FAIL (`ModuleNotFoundError: No module named 'orbit_client'`).

- [ ] **Step 3: Write minimal `orbit_client.py`**

Create `orbit_client.py`:

```python
"""Async wrapper around the Orbit MCP server.

Exposes one public coroutine: `fetch_all_comments(project_id, cfg)`.
"""

import json
import logging
from contextlib import asynccontextmanager
from typing import Any

from mcp import ClientSession
from mcp.client.streamable_http import streamablehttp_client

from config import Config

logger = logging.getLogger(__name__)


@asynccontextmanager
async def _open_session(url: str, token: str):
    """Open an MCP session against the given URL, yielding ClientSession."""
    headers = {"Authorization": f"Bearer {token}"}
    async with streamablehttp_client(url, headers=headers) as (read, write, _meta):
        async with ClientSession(read, write) as session:
            await session.initialize()
            yield session


def _parse_tool_result(result: Any) -> dict:
    """Extract the JSON payload from a CallToolResult."""
    if not result.content:
        return {}
    text = result.content[0].text
    return json.loads(text)


async def fetch_all_comments(project_id: str, cfg: Config) -> list[dict]:
    """Return a flat list of comments across every task in the project.

    Each item: {comment_id, task_id, task_name, author, text, timestamp}.
    A failure on one task is logged and skipped; the rest continue.
    """
    async with _open_session(cfg.orbit_mcp_url, cfg.orbit_mcp_token) as session:
        tasks_result = await session.call_tool(
            "get_project_task_list", {"project_id": project_id}
        )
        tasks = _parse_tool_result(tasks_result).get("tasks", [])

        all_comments: list[dict] = []
        for task in tasks:
            task_id = task.get("id")
            task_name = task.get("name", "")
            try:
                comments_result = await session.call_tool(
                    "list_task_comments", {"task_id": task_id}
                )
                comments = _parse_tool_result(comments_result).get("comments", [])
            except Exception as exc:  # noqa: BLE001 — MCP can raise many error types
                logger.warning(
                    "Failed to fetch comments for task %s (%s): %s; skipping.",
                    task_id, task_name, exc,
                )
                continue

            for c in comments:
                all_comments.append({
                    "comment_id": c.get("id"),
                    "task_id": task_id,
                    "task_name": task_name,
                    "author": c.get("author"),
                    "text": c.get("text", ""),
                    "timestamp": c.get("created_at"),
                })

        return all_comments
```

- [ ] **Step 4: Run test to verify it passes**

Run:

```bash
pytest tests/test_orbit_client.py -v
```

Expected: PASS.

- [ ] **Step 5: Add failing test for per-task error tolerance**

Append to `tests/test_orbit_client.py`:

```python
async def test_one_task_failure_does_not_break_others(fake_session, caplog):
    fake_session.call_tool.side_effect = [
        _tool_result({"tasks": [
            {"id": "t1", "name": "Good task"},
            {"id": "t2", "name": "Bad task"},
            {"id": "t3", "name": "Another good task"},
        ]}),
        _tool_result({"comments": [
            {"id": "c1", "text": "first", "author": "A", "created_at": "2026-05-20"},
        ]}),
        RuntimeError("MCP boom on task t2"),
        _tool_result({"comments": [
            {"id": "c3", "text": "third", "author": "C", "created_at": "2026-05-22"},
        ]}),
    ]

    with caplog.at_level("WARNING"):
        comments = await orbit_client.fetch_all_comments("proj-1", _cfg())

    assert [c["comment_id"] for c in comments] == ["c1", "c3"]
    assert any("t2" in rec.message and "skipping" in rec.message
               for rec in caplog.records)


async def test_empty_tasks_returns_empty_list(fake_session):
    fake_session.call_tool.side_effect = [
        _tool_result({"tasks": []}),
    ]
    assert await orbit_client.fetch_all_comments("proj-1", _cfg()) == []
```

- [ ] **Step 6: Run all orbit_client tests**

Run:

```bash
pytest tests/test_orbit_client.py -v
```

Expected: 3 PASSED.

- [ ] **Step 7: Commit**

```bash
git add orbit_client.py tests/test_orbit_client.py
git commit -m "feat(orbit-client): add MCP wrapper to fetch all comments for a project"
```

---

## Task 5: `analyzer.py` orchestrator

**Files:**
- Create: `analyzer.py`

No unit tests (per spec — it's pure glue, exercised by the smoke test in Task 7).

- [ ] **Step 1: Write `analyzer.py`**

Create `analyzer.py`:

```python
"""Entry point: prompt for a project ID, classify comments, print + save matches."""

import asyncio
import json
import logging
import sys

from config import Config, load_config, validate_prompts
from classifier import is_quotation
from orbit_client import fetch_all_comments


def _setup_logging() -> None:
    logging.basicConfig(
        level=logging.INFO,
        format="%(levelname)s %(name)s: %(message)s",
        stream=sys.stderr,
    )


def _prompt_for_project_id() -> str:
    pid = input("Enter project ID: ").strip()
    if not pid:
        pid = input("Project ID cannot be empty. Enter project ID: ").strip()
    if not pid:
        print("No project ID provided. Exiting.", file=sys.stderr)
        sys.exit(1)
    return pid


def _print_matches(matches: list[dict]) -> None:
    if not matches:
        print("\nNo quotation-related comments found.")
        return
    print(f"\nFound {len(matches)} quotation-related comment(s):\n")
    for i, c in enumerate(matches, start=1):
        author = c.get("author") or "Unknown"
        task_name = c.get("task_name") or "Unknown task"
        text = c.get("text", "")
        print(f'{i}. [Task: {task_name}] {author}: "{text}"')


def _save_matches(matches: list[dict], output_file: str) -> None:
    with open(output_file, "w", encoding="utf-8") as f:
        json.dump(matches, f, indent=2, ensure_ascii=False)
    print(f"\nSaved to {output_file}")


def main() -> None:
    _setup_logging()

    try:
        cfg = load_config()
        validate_prompts()
    except RuntimeError as exc:
        print(f"Configuration error: {exc}", file=sys.stderr)
        sys.exit(1)

    project_id = _prompt_for_project_id()

    print("Connecting to Orbit MCP...")
    try:
        comments = asyncio.run(fetch_all_comments(project_id, cfg))
    except Exception as exc:  # noqa: BLE001 — MCP errors vary
        print(f"Failed to fetch comments from Orbit: {exc}", file=sys.stderr)
        sys.exit(1)

    task_count = len({c["task_id"] for c in comments})
    print(f"Found {len(comments)} comments across {task_count} task(s).")

    if not comments:
        _save_matches([], cfg.output_file)
        sys.exit(0)

    print("Classifying...")
    matches = [c for c in comments if is_quotation(c["text"], cfg)]
    print(f"Done. {len(matches)} quotation-related comment(s) found.")

    _print_matches(matches)
    _save_matches(matches, cfg.output_file)


if __name__ == "__main__":
    main()
```

- [ ] **Step 2: Verify it imports cleanly**

Run:

```bash
python -c "import analyzer"
```

Expected: no output, exit 0.

- [ ] **Step 3: Verify the full test suite still passes**

Run:

```bash
pytest -v
```

Expected: all unit tests pass (config: 5, classifier: 6, orbit_client: 3 = 14 PASSED).

- [ ] **Step 4: Commit**

```bash
git add analyzer.py
git commit -m "feat(analyzer): add orchestrator entry point"
```

---

## Task 6: `README.md`

**Files:**
- Create: `README.md`

- [ ] **Step 1: Write `README.md`**

Create `README.md`:

````markdown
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
````

- [ ] **Step 2: Commit**

```bash
git add README.md
git commit -m "docs: add README with setup + run instructions"
```

---

## Task 7: End-to-end smoke test

**Files:**
- Create: `tests/test_smoke.py`

This test is opt-in: it runs only when invoked with `pytest -m smoke` AND the `SMOKE_PROJECT_ID` env var is set. It hits real Orbit + real OpenRouter, so it requires real credentials in `.env`.

- [ ] **Step 1: Write `tests/test_smoke.py`**

Create `tests/test_smoke.py`:

```python
"""End-to-end smoke test against real Orbit MCP + real OpenRouter.

Skipped unless SMOKE_PROJECT_ID is set in the environment.
Run with: pytest -m smoke
"""

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

pytestmark = pytest.mark.smoke


@pytest.fixture
def project_id() -> str:
    pid = os.environ.get("SMOKE_PROJECT_ID")
    if not pid:
        pytest.skip("SMOKE_PROJECT_ID not set; skipping smoke test.")
    return pid


def test_full_pipeline_runs_and_writes_json(project_id, tmp_path, monkeypatch):
    # Redirect output file to a temp location so we don't pollute the repo
    output_file = tmp_path / "quotation_comments.json"
    monkeypatch.setenv("OUTPUT_FILE", str(output_file))

    project_root = Path(__file__).parent.parent

    result = subprocess.run(
        [sys.executable, "analyzer.py"],
        cwd=project_root,
        input=f"{project_id}\n",
        capture_output=True,
        text=True,
        timeout=300,  # 5 min cap
        env={**os.environ, "OUTPUT_FILE": str(output_file)},
    )

    assert result.returncode == 0, (
        f"analyzer.py exited {result.returncode}\n"
        f"stdout:\n{result.stdout}\n"
        f"stderr:\n{result.stderr}"
    )
    assert output_file.exists(), "Output JSON file was not created"

    with output_file.open() as f:
        data = json.load(f)
    assert isinstance(data, list), f"Output should be a JSON list, got {type(data)}"
```

- [ ] **Step 2: Verify the smoke test is skipped by default**

Run:

```bash
pytest -v
```

Expected: all 14 unit tests PASSED, smoke test is **not** collected (because `pytest.ini` has `addopts = -m "not smoke"`).

- [ ] **Step 3: Verify the smoke test is collected with the smoke marker**

Run:

```bash
pytest -m smoke -v --collect-only
```

Expected: shows `test_full_pipeline_runs_and_writes_json`. (Running it for real requires `SMOKE_PROJECT_ID` and real `.env` credentials — that's a manual step you do after the user provides them.)

- [ ] **Step 4: Commit**

```bash
git add tests/test_smoke.py
git commit -m "test: add opt-in end-to-end smoke test"
```

---

## Self-review

**Spec coverage check (Section by section):**
- 1 Purpose → covered by all tasks
- 2 User-facing flow → Task 5 (`_prompt_for_project_id`, `_print_matches`)
- 3 Architecture → Tasks 1–5 create all files in the layout
- 4 Data flow → Task 5 implements the recipe end-to-end
- 5 Classifier → Task 3 (model, API call, prompt, parsing, settings rationale all implemented or wired through `prompts.py`)
- 6 Error handling → covered: `.env` missing (Task 2 tests), project ID empty (Task 5), MCP fail (Task 5 `try/except`), per-task fail (Task 4 tests), OpenRouter fail/timeout/malformed (Task 3 tests), zero matches (Task 5 `_save_matches([], ...)`)
- 7 Testing → unit tests in Tasks 2/3/4, smoke test in Task 7
- 8 Configuration → Task 1 (`.env.example`) + Task 2 (loader)
- 9 Out of scope → none of the excluded items appear in any task ✓
- 10 Open items → noted in `prompts.py` placeholders + README instructions

**Placeholder scan:** every step has actual code/commands. No "implement later" / "similar to". The one TBD-by-design is `prompts.py`'s `REPLACE_ME_*` constants, which is the user's input slot, validated explicitly in Task 2.

**Type/signature consistency:**
- `Config` dataclass: fields used identically in tests and `analyzer.py` ✓
- `is_quotation(text, cfg) -> bool` — same signature in classifier + tests + analyzer ✓
- `fetch_all_comments(project_id, cfg) -> list[dict]` — same signature in orbit_client + tests + analyzer ✓
- Comment dict keys (`comment_id`, `task_id`, `task_name`, `author`, `text`, `timestamp`) — same set written in `orbit_client._parse_tool_result` and read in `analyzer._print_matches` / `_save_matches` ✓

No issues found.
