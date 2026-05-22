"""Prompt configuration for the quotation classifier.

EDIT THE TWO CONSTANTS BELOW BEFORE RUNNING THE SCRIPT.
"""

# One or two sentences describing what makes a comment "quotation-related".
QUOTATION_CRITERIA = (
    "A comment about quotation or estimation activity for a client — "
    "discussing the estimation sheet, hours estimates, phased pricing "
    "breakdowns, add-on or optional scope, or reviewing/confirming a "
    "quotation document. Generic mentions of 'quote' as a citation do NOT count."
)

# Two example YES comments and two example NO comments (used as few-shot examples).
EXAMPLES_YES = [
    (
        "@Ellen Thomas I have added the hours in the Estimation sheet. "
        "Jay Pandya prepared a document outlining two phases — Phase 1 covers "
        "the core requirements requested by the client, Phase 2 includes our "
        "additional recommendations and enhancements. Timelines provided for "
        "both. Add-on hours added in a separate sheet for visibility into "
        "the overall scope and optional items."
    ),
    (
        "You are correct, and we have provided both options in the document "
        "along with the add-ons shared previously. The hours have also been "
        "updated in the estimation sheet. Please review the attached document "
        "for complete visibility."
    ),
]
EXAMPLES_NO = [
    "Logo files uploaded to the shared drive.",
    "Standup notes from today's meeting are attached.",
]


def build_system_prompt() -> str:
    """Assemble the classifier system prompt from the constants above."""
    yes_lines = "\n".join(f'  - "{ex}"' for ex in EXAMPLES_YES)
    no_lines = "\n".join(f'  - "{ex}"' for ex in EXAMPLES_NO)
    return (
        "You are a strict binary classifier. Your only job is to decide whether a "
        "project-management comment is about a quotation.\n\n"
        f"A \"quotation comment\" is: {QUOTATION_CRITERIA}\n\n"
        f"Examples of YES:\n{yes_lines}\n\n"
        f"Examples of NO:\n{no_lines}\n\n"
        "Reply with exactly one word: \"yes\" or \"no\". "
        "No punctuation. No explanation."
    )
