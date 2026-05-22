"""Entry point: prompt for a project ID, classify comments, print + save matches."""

import asyncio
import json
import logging
import sys

from config import Config, load_config, validate_prompts
from classifier import is_quotation
from orbit_client import fetch_all_comments


def _setup_logging() -> None:
    logging.basicConfig(
        level=logging.INFO,
        format="%(levelname)s %(name)s: %(message)s",
        stream=sys.stderr,
    )


def _prompt_for_project_id() -> str:
    pid = input("Enter project ID: ").strip()
    if not pid:
        pid = input("Project ID cannot be empty. Enter project ID: ").strip()
    if not pid:
        print("No project ID provided. Exiting.", file=sys.stderr)
        sys.exit(1)
    return pid


def _print_matches(matches: list[dict]) -> None:
    if not matches:
        print("\nNo quotation-related comments found.")
        return
    print(f"\nFound {len(matches)} quotation-related comment(s):\n")
    for i, c in enumerate(matches, start=1):
        author = c.get("author") or "Unknown"
        task_name = c.get("task_name") or "Unknown task"
        text = c.get("text", "")
        print(f'{i}. [Task: {task_name}] {author}: "{text}"')


def _save_matches(matches: list[dict], output_file: str) -> None:
    with open(output_file, "w", encoding="utf-8") as f:
        json.dump(matches, f, indent=2, ensure_ascii=False)
    print(f"\nSaved to {output_file}")


def main() -> None:
    _setup_logging()

    try:
        cfg = load_config()
        validate_prompts()
    except RuntimeError as exc:
        print(f"Configuration error: {exc}", file=sys.stderr)
        sys.exit(1)

    project_id = _prompt_for_project_id()

    print("Connecting to Orbit MCP...")
    try:
        comments = asyncio.run(fetch_all_comments(project_id, cfg))
    except Exception as exc:  # noqa: BLE001 — MCP errors vary
        print(f"Failed to fetch comments from Orbit: {exc}", file=sys.stderr)
        sys.exit(1)

    task_count = len({c["task_id"] for c in comments})
    print(f"Found {len(comments)} comments across {task_count} task(s).")

    if not comments:
        _save_matches([], cfg.output_file)
        sys.exit(0)

    print("Classifying...")
    matches = [c for c in comments if is_quotation(c["text"], cfg)]
    print(f"Done. {len(matches)} quotation-related comment(s) found.")

    _print_matches(matches)
    _save_matches(matches, cfg.output_file)


if __name__ == "__main__":
    main()
