import importlib
import sys

import pytest


def _reload_config(monkeypatch, **env):
    """Reload config.py with a fresh environment for isolation."""
    for k in ["ORBIT_MCP_URL", "OPENROUTER_API_KEY",
              "OPENROUTER_MODEL", "OUTPUT_FILE", "OAUTH_CACHE_FILE"]:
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
            OPENROUTER_API_KEY="k",
        ).load_config()


def test_missing_openrouter_key_raises(monkeypatch):
    with pytest.raises(RuntimeError, match="OPENROUTER_API_KEY"):
        _reload_config(
            monkeypatch,
            ORBIT_MCP_URL="u",
        ).load_config()


def test_unedited_prompt_criteria_raises(monkeypatch):
    cfg_module = _reload_config(
        monkeypatch,
        ORBIT_MCP_URL="u",
        OPENROUTER_API_KEY="k",
    )
    cfg_module.load_config()
    # Force the placeholder text in the prompts module so the test is
    # independent of whatever prompts.py currently contains.
    import prompts
    monkeypatch.setattr(prompts, "QUOTATION_CRITERIA", "REPLACE_ME_WITH_REAL_CRITERIA")
    monkeypatch.setattr(prompts, "EXAMPLES_YES", ["REPLACE_ME_YES_1", "REPLACE_ME_YES_2"])
    monkeypatch.setattr(prompts, "EXAMPLES_NO", ["REPLACE_ME_NO_1", "REPLACE_ME_NO_2"])
    with pytest.raises(RuntimeError, match="QUOTATION_CRITERIA"):
        cfg_module.validate_prompts()


def test_filled_prompts_pass(monkeypatch):
    cfg_module = _reload_config(
        monkeypatch,
        ORBIT_MCP_URL="u",
        OPENROUTER_API_KEY="k",
    )
    import prompts
    monkeypatch.setattr(prompts, "QUOTATION_CRITERIA", "real criteria")
    monkeypatch.setattr(prompts, "EXAMPLES_YES", ["a", "b"])
    monkeypatch.setattr(prompts, "EXAMPLES_NO", ["c", "d"])
    cfg_module.validate_prompts()
