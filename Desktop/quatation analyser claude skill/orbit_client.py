"""Async wrapper around the Orbit MCP server.

Exposes one public coroutine: `fetch_all_comments(project_id, cfg)`.
Auth: OAuth 2.1 + PKCE via the MCP SDK's OAuthClientProvider. Tokens are
cached to a local JSON file so the browser flow only runs on first use
(or when the refresh token expires).
"""

import json
import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from mcp import ClientSession
from mcp.client.streamable_http import streamablehttp_client

from config import Config
from oauth_helper import build_oauth_provider

logger = logging.getLogger(__name__)


@asynccontextmanager
async def _open_session(cfg: Config):
    """Open an MCP session against the Orbit server using OAuth."""
    auth_provider = build_oauth_provider(cfg.orbit_mcp_url, Path(cfg.oauth_cache_file))
    async with streamablehttp_client(cfg.orbit_mcp_url, auth=auth_provider) as (read, write, _meta):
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
    async with _open_session(cfg) as session:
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
