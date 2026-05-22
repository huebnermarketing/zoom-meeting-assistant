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
