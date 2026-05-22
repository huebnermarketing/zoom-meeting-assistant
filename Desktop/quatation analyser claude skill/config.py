"""Load and validate configuration from environment / .env file."""

import os
from dataclasses import dataclass

from dotenv import load_dotenv

REQUIRED_KEYS = ["ORBIT_MCP_URL", "OPENROUTER_API_KEY"]

DEFAULT_MODEL = "meta-llama/llama-3.3-70b-instruct:free"
DEFAULT_OUTPUT_FILE = "quotation_comments.json"
DEFAULT_OAUTH_CACHE_FILE = ".orbit_oauth_cache.json"


@dataclass(frozen=True)
class Config:
    orbit_mcp_url: str
    openrouter_api_key: str
    openrouter_model: str
    output_file: str
    oauth_cache_file: str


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
        openrouter_api_key=os.environ["OPENROUTER_API_KEY"],
        openrouter_model=os.environ.get("OPENROUTER_MODEL", DEFAULT_MODEL),
        output_file=os.environ.get("OUTPUT_FILE", DEFAULT_OUTPUT_FILE),
        oauth_cache_file=os.environ.get("OAUTH_CACHE_FILE", DEFAULT_OAUTH_CACHE_FILE),
    )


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
