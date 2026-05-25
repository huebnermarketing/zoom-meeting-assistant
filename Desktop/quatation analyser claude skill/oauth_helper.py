"""OAuth 2.1 + PKCE flow for the Orbit MCP server.

Handles browser launch, localhost callback capture, and token caching to a
local JSON file. Designed for interactive CLI use: opens the user's browser
on first run (or when the cached refresh token expires), then runs unattended.
"""

import asyncio
import http.server
import json
import logging
import socket
import threading
import webbrowser
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from mcp.client.auth import OAuthClientProvider, TokenStorage
from mcp.shared.auth import OAuthClientInformationFull, OAuthClientMetadata, OAuthToken

logger = logging.getLogger(__name__)

CALLBACK_PORT = 8765
CALLBACK_PATH = "/callback"
REDIRECT_URI = f"http://localhost:{CALLBACK_PORT}{CALLBACK_PATH}"


class FileTokenStorage(TokenStorage):
    """Persists OAuth client info + tokens to a single JSON file."""

    def __init__(self, path: Path):
        self.path = Path(path)

    def _load(self) -> dict:
        if not self.path.exists():
            return {}
        try:
            return json.loads(self.path.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError):
            return {}

    def _save(self, data: dict) -> None:
        self.path.write_text(json.dumps(data, indent=2), encoding="utf-8")

    async def get_tokens(self) -> OAuthToken | None:
        raw = self._load().get("tokens")
        if not raw:
            return None
        return OAuthToken.model_validate(raw)

    async def set_tokens(self, tokens: OAuthToken) -> None:
        data = self._load()
        data["tokens"] = tokens.model_dump(mode="json")
        self._save(data)

    async def get_client_info(self) -> OAuthClientInformationFull | None:
        raw = self._load().get("client_info")
        if not raw:
            return None
        return OAuthClientInformationFull.model_validate(raw)

    async def set_client_info(self, client_info: OAuthClientInformationFull) -> None:
        data = self._load()
        data["client_info"] = client_info.model_dump(mode="json")
        self._save(data)


async def _open_in_browser(auth_url: str) -> None:
    """Print + open the auth URL in the user's default browser."""
    print(f"\nOpening browser to authenticate with Orbit:\n  {auth_url}\n")
    print("If the browser does not open, copy the URL above and paste it manually.\n")
    webbrowser.open(auth_url)


async def _await_callback() -> tuple[str, str | None]:
    """Run a one-shot HTTP server on CALLBACK_PORT, return (code, state)."""
    received: dict[str, str | None] = {"code": None, "state": None, "error": None}

    class _Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802 — required name
            parsed = urlparse(self.path)
            if parsed.path != CALLBACK_PATH:
                self.send_response(404)
                self.end_headers()
                return
            params = parse_qs(parsed.query)
            received["code"] = (params.get("code") or [None])[0]
            received["state"] = (params.get("state") or [None])[0]
            received["error"] = (params.get("error") or [None])[0]
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            if received["error"]:
                self.wfile.write(
                    f"<html><body><h1>Authentication failed: {received['error']}</h1>"
                    "<p>You can close this tab.</p></body></html>".encode("utf-8")
                )
            else:
                self.wfile.write(
                    b"<html><body><h1>Authentication complete.</h1>"
                    b"<p>You can close this tab and return to the script.</p></body></html>"
                )

        def log_message(self, *args, **kwargs):  # silence default access log
            pass

    try:
        server = http.server.HTTPServer(("localhost", CALLBACK_PORT), _Handler)
    except OSError as exc:
        raise RuntimeError(
            f"Cannot listen on localhost:{CALLBACK_PORT} for the OAuth callback. "
            f"Make sure no other process is using this port. ({exc})"
        ) from exc

    thread = threading.Thread(target=server.handle_request, daemon=True)
    thread.start()
    while thread.is_alive():
        await asyncio.sleep(0.1)
    server.server_close()

    if received["error"]:
        raise RuntimeError(f"OAuth authorization failed: {received['error']}")
    if not received["code"]:
        raise RuntimeError("OAuth callback received no authorization code.")
    return received["code"], received["state"]


def build_oauth_provider(server_url: str, cache_path: Path) -> OAuthClientProvider:
    """Construct an OAuthClientProvider wired to the browser flow + file cache."""
    storage = FileTokenStorage(cache_path)
    client_metadata = OAuthClientMetadata(
        redirect_uris=[REDIRECT_URI],
        token_endpoint_auth_method="none",  # public client (PKCE only)
        grant_types=["authorization_code", "refresh_token"],
        response_types=["code"],
        scope="mcp:use",
        client_name="Orbit Quotation Classifier",
    )
    return OAuthClientProvider(
        server_url=server_url,
        client_metadata=client_metadata,
        storage=storage,
        redirect_handler=_open_in_browser,
        callback_handler=_await_callback,
    )
