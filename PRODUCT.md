# Product

## Register

product

## Users

Sales reps in live, high-stakes Zoom calls with prospects and clients. Cognitive load is already maxed out: they're listening to the client, watching for buying signals, thinking about the next question, and managing their own delivery. The Meeting Copilot window sits beside or on top of the Zoom client as a floating overlay, glanced at peripherally — never as the primary focus. They might look at it for half a second between sentences, scan a single suggestion, and either say it word-for-word or use it as a prompt. If the UI takes more than one second to read, it has failed.

Secondary user: the rep reviewing transcripts and deal cards after the call to capture intel and follow-up actions. Lower urgency, but the same person, so visual coherence between live mode and review mode matters.

## Product Purpose

A real-time AI co-pilot that listens to the client (via system audio + Zoom captions), detects when a question is being asked, retrieves relevant context from the rep's product knowledge (a PDF / RAG index), and generates a ready-to-speak natural response in under 4 seconds end-to-end. The rep doesn't have to think — they read, they speak, the call keeps moving.

Success looks like: reps stop fearing tough questions, tough calls feel less cognitively expensive, and the suggestion engine becomes invisible infrastructure — the rep notices it only when it's right, not when it's loud.

## Brand Personality

**Calm · confident · expert.** A senior advisor whispering in the rep's ear, not a flashy assistant demanding attention. The interface should feel like Linear or Raycast — a precision instrument used by people who know what they're doing — but with Notion-level quietness so it never competes for cognitive bandwidth during a live call. Power tool aesthetic, restrained tone. Tight density, but it breathes.

Voice in UI copy is direct and unembellished: it tells the rep what's happening, never explains itself, never apologizes, never celebrates. The rep should trust it the way they trust a metronome — invisible until it matters.

## Anti-references

- **Generic SaaS dashboard.** Card grids everywhere, gradient hero blocks, side-stripe accents on every panel, hero-metric templates, blue-accent reflex. The default AI-tool look. We are not that.
- **Meeting-assistant lane (Granola, Otter, Fathom).** Soft pastel accents, friendly cartoon empty states, transcript-as-decoration. We share a category but not an aesthetic — those products optimize for after-the-call review; we optimize for in-the-call survival.
- **AI-startup neon.** Glowing buttons, glassmorphism panels, animated gradient backgrounds, particle effects. Loud, dated, distracting in a context where distraction is the enemy.
- **Cards everywhere.** Nesting cards inside cards, wrapping every section in a `rounded-xl border` container. Cards are the lazy answer. Use them only when they're truly the best affordance for the data.

## Design Principles

1. **Invisible until it matters.** The interface should disappear into the rep's peripheral vision and only assert presence when a suggestion arrives. Motion, color, and contrast are all reserved for moments that demand attention — never decorative.
2. **One-second readability.** Every suggestion must be scannable in under a second: clear hierarchy, generous line-length cap, weight contrast doing the work of color. If the rep has to "read carefully," we've already lost.
3. **Density without noise.** Linear-like information density (deal card, transcript, suggestion, status all visible) but Notion-like restraint (no decorative borders, no gradient flourishes, no busy backgrounds). Tight, but it breathes.
4. **Trust through consistency.** Sales reps don't trust tools that look different every release. Stable visual rhythm — same spacing rules, same focus treatments, same motion curves throughout. Boring is a feature.
5. **The transcript is content, not chrome.** Conversation history is the most valuable element on screen — it gets the typographic and spatial care normally reserved for an editorial article, not the visual treatment of a chat UI.

## Accessibility & Inclusion

- **Reduced motion support is required.** The app is used during cognitive load by people who may have motion sensitivity or who simply need to lower distraction. Honor `prefers-reduced-motion: reduce` — strip transitions, disable any non-essential animation, keep only state changes that communicate function.
- WCAG 2.1 AA contrast is a working baseline (text ≥4.5:1, UI ≥3:1) but not formally targeted. Re-verify when the visual system is tightened.
- Keyboard navigation: not a stated requirement yet, but the app is used hands-on-keyboard during calls — confirm every interactive control is keyboard-reachable as the design tightens.
