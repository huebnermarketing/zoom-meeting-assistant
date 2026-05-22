"""Async wrapper around the Orbit MCP server.

Exposes one public coroutine: `fetch_all_comments(project_id, cfg)`.
Auth: OAuth 2.1 + PKCE via the MCP SDK's OAuthClientProvider. Tokens are
cached to a local JSON file so the browser flow only runs on first use
(or when the refresh token expires).
"""

import html
import json
import logging
from contextlib import asynccontextmanager
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

from mcp import ClientSession
from mcp.client.streamable_http import streamablehttp_client

from config import Config
from oauth_helper import build_oauth_provider

logger = logging.getLogger(__name__)

# Orbit MCP pagination caps (per the tool schemas)
_TASKS_PER_PAGE = 500
_COMMENTS_PER_PAGE = 200


class _TextExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self._parts: list[str] = []

    def handle_data(self, data: str) -> None:
        self._parts.append(data)

    def text(self) -> str:
        return " ".join("".join(self._parts).split())


def strip_html(s: str | None) -> str:
    """Convert Orbit's HTML comment body to clean plain text."""
    if not s:
        return ""
    parser = _TextExtractor()
    parser.feed(html.unescape(s))
    return parser.text()


@asynccontextmanager
async def _open_session(cfg: Config):
    """Open an MCP session against the Orbit server using OAuth."""
    auth_provider = build_oauth_provider(cfg.orbit_mcp_url, Path(cfg.oauth_cache_file))
    async with streamablehttp_client(cfg.orbit_mcp_url, auth=auth_provider) as (read, write, _meta):
        async with ClientSession(read, write) as session:
            await session.initialize()
            yield session


def _parse_tool_result(result: Any) -> dict:
    """Extract the JSON payload from a CallToolResult.

    Raises RuntimeError when the tool reported isError=True (the content text
    is then a human-readable error message, not JSON).
    """
    if not result.content:
        return {}
    text = result.content[0].text
    if getattr(result, "isError", False):
        raise RuntimeError(f"Orbit MCP tool error: {text}")
    return json.loads(text)


def _flatten_comments(raw_comments: list[dict], task_id: int, task_name: str) -> list[dict]:
    """Flatten Orbit comments (including nested replies) to our output shape."""
    out: list[dict] = []
    for c in raw_comments or []:
        out.append({
            "comment_id": c.get("id"),
            "task_id": task_id,
            "task_name": task_name,
            "author": c.get("user_name"),
            "text": strip_html(c.get("comment")),
            "timestamp": c.get("created_at"),
        })
        replies = c.get("replies")
        if replies:
            out.extend(_flatten_comments(replies, task_id, task_name))
    return out


async def fetch_all_comments(project_id: str | int, cfg: Config) -> list[dict]:
    """Return a flat list of comments across every task in the project.

    Each item: {comment_id, task_id, task_name, author, text, timestamp}.
    A failure on one task is logged and skipped; the rest continue.
    """
    project_id_int = int(project_id)

    async with _open_session(cfg) as session:
        tasks_result = await session.call_tool(
            "get_project_task_list",
            {"project_id": project_id_int, "per_page": _TASKS_PER_PAGE, "is_completed": "all"},
        )
        tasks = _parse_tool_result(tasks_result).get("data", [])

        all_comments: list[dict] = []
        for task in tasks:
            task_id = task.get("id")
            task_name = task.get("task_title") or ""
            try:
                comments_result = await session.call_tool(
                    "list_task_comments",
                    {"task_id": task_id, "per_page": _COMMENTS_PER_PAGE},
                )
                raw_comments = _parse_tool_result(comments_result).get("data", [])
            except Exception as exc:  # noqa: BLE001 — MCP can raise many error types
                logger.warning(
                    "Failed to fetch comments for task %s (%s): %s; skipping.",
                    task_id, task_name, exc,
                )
                continue

            all_comments.extend(_flatten_comments(raw_comments, task_id, task_name))

        return all_comments
