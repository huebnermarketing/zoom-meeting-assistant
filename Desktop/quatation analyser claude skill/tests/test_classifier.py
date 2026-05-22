import httpx
import pytest
import respx

import classifier
from config import Config


def _cfg():
    return Config(
        orbit_mcp_url="u",
        openrouter_api_key="fake-key",
        openrouter_model="test-model",
        output_file="out.json",
        oauth_cache_file="cache.json",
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
