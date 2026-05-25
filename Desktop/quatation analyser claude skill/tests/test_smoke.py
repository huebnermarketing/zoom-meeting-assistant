"""End-to-end smoke test against real Orbit MCP + real OpenRouter.

Skipped unless SMOKE_PROJECT_ID is set in the environment.
Run with: pytest -m smoke
"""

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

pytestmark = pytest.mark.smoke


@pytest.fixture
def project_id() -> str:
    pid = os.environ.get("SMOKE_PROJECT_ID")
    if not pid:
        pytest.skip("SMOKE_PROJECT_ID not set; skipping smoke test.")
    return pid


def test_full_pipeline_runs_and_writes_json(project_id, tmp_path, monkeypatch):
    # Redirect output file to a temp location so we don't pollute the repo
    output_file = tmp_path / "quotation_comments.json"
    monkeypatch.setenv("OUTPUT_FILE", str(output_file))

    project_root = Path(__file__).parent.parent

    result = subprocess.run(
        [sys.executable, "analyzer.py"],
        cwd=project_root,
        input=f"{project_id}\n",
        capture_output=True,
        text=True,
        timeout=300,  # 5 min cap
        env={**os.environ, "OUTPUT_FILE": str(output_file)},
    )

    assert result.returncode == 0, (
        f"analyzer.py exited {result.returncode}\n"
        f"stdout:\n{result.stdout}\n"
        f"stderr:\n{result.stderr}"
    )
    assert output_file.exists(), "Output JSON file was not created"

    with output_file.open() as f:
        data = json.load(f)
    assert isinstance(data, list), f"Output should be a JSON list, got {type(data)}"
