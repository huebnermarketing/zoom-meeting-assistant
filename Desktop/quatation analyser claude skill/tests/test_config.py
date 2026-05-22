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
