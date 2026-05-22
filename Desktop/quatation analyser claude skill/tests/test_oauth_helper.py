"""Unit tests for FileTokenStorage. Browser/callback handlers are smoke-tested only."""

import json
from pathlib import Path

import pytest

from mcp.shared.auth import OAuthClientInformationFull, OAuthToken

from oauth_helper import FileTokenStorage


def _sample_tokens() -> OAuthToken:
    return OAuthToken(
        access_token="at-123",
        token_type="Bearer",
        expires_in=3600,
        scope="mcp:use",
        refresh_token="rt-456",
    )


def _sample_client_info() -> OAuthClientInformationFull:
    return OAuthClientInformationFull(
        client_id="cid-abc",
        redirect_uris=["http://localhost:8765/callback"],
        token_endpoint_auth_method="none",
        scope="mcp:use",
        client_name="Orbit Quotation Classifier",
    )


async def test_get_tokens_returns_none_when_file_missing(tmp_path: Path):
    storage = FileTokenStorage(tmp_path / "cache.json")
    assert await storage.get_tokens() is None


async def test_get_client_info_returns_none_when_file_missing(tmp_path: Path):
    storage = FileTokenStorage(tmp_path / "cache.json")
    assert await storage.get_client_info() is None


async def test_set_then_get_tokens_roundtrips(tmp_path: Path):
    storage = FileTokenStorage(tmp_path / "cache.json")
    await storage.set_tokens(_sample_tokens())
    loaded = await storage.get_tokens()
    assert loaded is not None
    assert loaded.access_token == "at-123"
    assert loaded.refresh_token == "rt-456"


async def test_set_then_get_client_info_roundtrips(tmp_path: Path):
    storage = FileTokenStorage(tmp_path / "cache.json")
    await storage.set_client_info(_sample_client_info())
    loaded = await storage.get_client_info()
    assert loaded is not None
    assert loaded.client_id == "cid-abc"
    assert loaded.redirect_uris[0].unicode_string() == "http://localhost:8765/callback"


async def test_tokens_and_client_info_coexist_in_one_file(tmp_path: Path):
    storage = FileTokenStorage(tmp_path / "cache.json")
    await storage.set_client_info(_sample_client_info())
    await storage.set_tokens(_sample_tokens())
    # Both should still be readable
    assert (await storage.get_client_info()).client_id == "cid-abc"
    assert (await storage.get_tokens()).access_token == "at-123"


async def test_corrupt_file_returns_none(tmp_path: Path):
    cache = tmp_path / "cache.json"
    cache.write_text("not valid json", encoding="utf-8")
    storage = FileTokenStorage(cache)
    assert await storage.get_tokens() is None
    assert await storage.get_client_info() is None
