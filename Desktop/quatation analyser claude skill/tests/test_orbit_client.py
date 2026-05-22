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
        openrouter_api_key="k",
        openrouter_model="m",
        output_file="o.json",
        oauth_cache_file="cache.json",
    )


def _tool_result(payload, is_error: bool = False):
    """Mimic a CallToolResult: .content[0].text holds a JSON string."""
    text = json.dumps(payload) if not is_error else payload
    return SimpleNamespace(content=[SimpleNamespace(text=text)], isError=is_error)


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
    async def fake_open(_cfg):
        yield fake_session

    monkeypatch.setattr(orbit_client, "_open_session", fake_open)
    return fake_session


async def test_fetch_all_comments_flattens_across_tasks(fake_session):
    # First call: get_project_task_list returns 2 tasks (Orbit wraps in {data: [...]}).
    # Next 2 calls: list_task_comments for each task.
    fake_session.call_tool.side_effect = [
        _tool_result({"data": [
            {"id": 1, "task_title": "Logo design"},
            {"id": 2, "task_title": "Website build"},
        ]}),
        _tool_result({"data": [
            {"id": 11, "comment": "<p>Need a quote</p>", "user_name": "Jane", "created_at": "2026-05-20"},
        ]}),
        _tool_result({"data": [
            {"id": 22, "comment": "<p>Looks good</p>", "user_name": "Bob", "created_at": "2026-05-21"},
            {"id": 23, "comment": "<p>Pricing?</p>", "user_name": "Sue", "created_at": "2026-05-22"},
        ]}),
    ]

    comments = await orbit_client.fetch_all_comments("1", _cfg())

    assert len(comments) == 3
    assert comments[0]["task_id"] == 1
    assert comments[0]["task_name"] == "Logo design"
    assert comments[0]["text"] == "Need a quote"  # HTML stripped
    assert comments[0]["author"] == "Jane"
    assert comments[2]["task_id"] == 2
    assert comments[2]["text"] == "Pricing?"


async def test_replies_are_flattened(fake_session):
    fake_session.call_tool.side_effect = [
        _tool_result({"data": [{"id": 1, "task_title": "T"}]}),
        _tool_result({"data": [
            {
                "id": 100, "comment": "<p>Top</p>", "user_name": "A", "created_at": "t1",
                "replies": [
                    {"id": 101, "comment": "<p>Reply 1</p>", "user_name": "B", "created_at": "t2"},
                    {"id": 102, "comment": "<p>Reply 2</p>", "user_name": "C", "created_at": "t3"},
                ],
            }
        ]}),
    ]
    comments = await orbit_client.fetch_all_comments("1", _cfg())
    assert [c["comment_id"] for c in comments] == [100, 101, 102]
    assert [c["author"] for c in comments] == ["A", "B", "C"]


async def test_isError_response_skips_task(fake_session, caplog):
    fake_session.call_tool.side_effect = [
        _tool_result({"data": [
            {"id": 1, "task_title": "Good"},
            {"id": 2, "task_title": "Errors out"},
        ]}),
        _tool_result({"data": [
            {"id": 50, "comment": "ok", "user_name": "X", "created_at": "t"},
        ]}),
        _tool_result("Permission denied for this task", is_error=True),
    ]
    with caplog.at_level("WARNING"):
        comments = await orbit_client.fetch_all_comments("1", _cfg())
    assert [c["comment_id"] for c in comments] == [50]
    assert any("Permission denied" in rec.message for rec in caplog.records)


async def test_one_task_failure_does_not_break_others(fake_session, caplog):
    fake_session.call_tool.side_effect = [
        _tool_result({"data": [
            {"id": 1, "task_title": "Good task"},
            {"id": 2, "task_title": "Bad task"},
            {"id": 3, "task_title": "Another good task"},
        ]}),
        _tool_result({"data": [
            {"id": 11, "comment": "first", "user_name": "A", "created_at": "2026-05-20"},
        ]}),
        RuntimeError("MCP boom on task 2"),
        _tool_result({"data": [
            {"id": 33, "comment": "third", "user_name": "C", "created_at": "2026-05-22"},
        ]}),
    ]

    with caplog.at_level("WARNING"):
        comments = await orbit_client.fetch_all_comments("1", _cfg())

    assert [c["comment_id"] for c in comments] == [11, 33]
    assert any("2" in rec.message and "skipping" in rec.message for rec in caplog.records)


async def test_empty_tasks_returns_empty_list(fake_session):
    fake_session.call_tool.side_effect = [
        _tool_result({"data": []}),
    ]
    assert await orbit_client.fetch_all_comments("1", _cfg()) == []


def test_strip_html_removes_tags_and_entities():
    raw = '<p>Hello <strong>world</strong> &amp; friends &nbsp;again</p>'
    assert orbit_client.strip_html(raw) == "Hello world & friends again"


def test_strip_html_handles_empty_and_none():
    assert orbit_client.strip_html("") == ""
    assert orbit_client.strip_html(None) == ""
