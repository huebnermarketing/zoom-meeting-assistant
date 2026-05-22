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
