"""Prompt configuration for the quotation classifier.

EDIT THE TWO CONSTANTS BELOW BEFORE RUNNING THE SCRIPT.
"""

# One or two sentences describing what makes a comment "quotation-related".
# Example: "A comment about pricing, cost estimates, proposal amounts, quote
# approvals, or quote revisions. Generic 'quote' (as in a citation) does NOT count."
QUOTATION_CRITERIA = "REPLACE_ME_WITH_REAL_CRITERIA"

# Two example YES comments and two example NO comments (used as few-shot examples).
EXAMPLES_YES = [
    "REPLACE_ME_WITH_YES_EXAMPLE_1",
    "REPLACE_ME_WITH_YES_EXAMPLE_2",
]
EXAMPLES_NO = [
    "REPLACE_ME_WITH_NO_EXAMPLE_1",
    "REPLACE_ME_WITH_NO_EXAMPLE_2",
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
