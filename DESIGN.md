---
name: Meeting Copilot
description: A real-time AI sales co-pilot that surfaces ready-to-speak suggestions during live Zoom calls.
colors:
  surface-base: "#0d0d1a"
  surface-raised: "#13132b"
  surface-overlay: "#1a1a33"
  text-primary: "#f4f4f8"
  text-secondary: "#9b9bab"
  text-muted: "#5a5a6c"
  text-disabled: "#3a3a48"
  border-subtle: "#1f1f33"
  border-default: "#2a2a40"
  state-go: "#22c55e"
  state-stop: "#ef4444"
  state-warn: "#fbbf24"
  accent-active: "#a78bfa"
typography:
  display:
    fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "16px"
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: "-0.01em"
  body:
    fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.55
    letterSpacing: "normal"
  caption:
    fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "normal"
  eyebrow:
    fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "10px"
    fontWeight: 500
    lineHeight: 1.2
    letterSpacing: "0.08em"
    textTransform: "uppercase"
  mono:
    fontFamily: "'SF Mono', 'Menlo', 'Consolas', ui-monospace, monospace"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.2
    letterSpacing: "normal"
rounded:
  none: "0"
  xs: "2px"
  sm: "4px"
  md: "6px"
  lg: "8px"
  full: "9999px"
spacing:
  px: "1px"
  "0.5": "2px"
  "1": "4px"
  "1.5": "6px"
  "2": "8px"
  "2.5": "10px"
  "3": "12px"
  "4": "16px"
  "5": "20px"
  "6": "24px"
motion:
  duration-instant: "1ms"
  duration-fast: "120ms"
  duration-base: "200ms"
  duration-slow: "320ms"
  ease-out: "cubic-bezier(0.22, 1, 0.36, 1)"
  ease-out-expo: "cubic-bezier(0.16, 1, 0.3, 1)"
components:
  button-primary:
    backgroundColor: "{colors.state-go}"
    textColor: "{colors.surface-base}"
    rounded: "{rounded.lg}"
    padding: "8px 16px"
    typography: "{typography.body}"
  button-stop:
    backgroundColor: "{colors.state-stop}"
    textColor: "{colors.surface-base}"
    rounded: "{rounded.lg}"
    padding: "8px 16px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.text-muted}"
    rounded: "{rounded.sm}"
    padding: "6px"
  select-input:
    backgroundColor: "{colors.surface-raised}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.sm}"
    padding: "6px 8px"
    typography: "{typography.caption}"
  transcript-bubble:
    backgroundColor: "transparent"
    textColor: "{colors.text-primary}"
    padding: "0"
    typography: "{typography.body}"
  suggestion-reply:
    backgroundColor: "transparent"
    textColor: "{colors.text-primary}"
    padding: "0 0 0 24px"
    typography: "{typography.body}"
  eyebrow-label:
    backgroundColor: "transparent"
    textColor: "{colors.text-muted}"
    typography: "{typography.eyebrow}"
---

## Overview

Meeting Copilot is a desktop overlay used by sales reps during live Zoom calls. It runs as a narrow Electron window (~400px wide), pinned beside or on top of the meeting client, and surfaces AI-generated suggestions in real time as the prospect speaks. The visual register is `product` — a precision tool, not a marketing surface — and aims at the **calm · confident · expert** tone described in `PRODUCT.md`.

The reference families this design lives near: Linear, Raycast, Vercel, and Stripe Dashboard. The reference families it explicitly avoids: generic SaaS dashboards (cards everywhere, gradient hero, blue-accent reflex), AI-startup neon (glassmorphism, glowing buttons), and the meeting-assistant lane (Granola / Otter / Fathom — soft pastels, transcript-as-decoration).

The defining tension is **density without noise.** Reps glance at this UI for a fraction of a second between sentences while listening to a client. Information density must be high (transcript + suggestion + status all visible at once) but visual energy must be low (no decorative borders, no gradient accents, no animation that competes for attention).

## Colors

A near-monochrome palette anchored on a deep tinted-violet surface. Neutrals are the primary working palette — accents appear only to encode state or focus, never decoration. There is no light mode. The `accent-active` violet is reserved for interactive emphasis (focus rings on the suggestion text) and used sparingly.

The surface scale (`surface-base` → `surface-raised` → `surface-overlay`) is a 3-step elevation system: base is the window background, raised lifts cards/inputs by ~3% luminosity, overlay is for modals. All neutrals are nominally tinted toward a cool violet hue (≈ 270°) to avoid the dead-cold feel of pure RGB whites and grays. Hex values listed here are sRGB approximations for compatibility with Stitch's linter; canonical values are OKLCH and live in `tailwind.config.js` once `/impeccable colorize` runs.

Text uses three semantic levels — `text-primary` for primary content (transcript, suggestion bodies), `text-secondary` for supporting prose, and `text-muted` for eyebrow labels and meta. `text-disabled` is reserved for actually disabled controls. Avoid creating ad-hoc opacity steps beyond these.

State colors (`state-go`, `state-stop`, `state-warn`) appear on the start/stop button and the volume meter — never on neutral chrome. They are paired with a state icon so meaning is not color-only (mandated for color-blind accessibility per `PRODUCT.md`).

## Typography

One family — system UI — with a four-role scale. The scale is intentionally narrow because the window is narrow; more sizes mean more rhythm decisions in a constrained surface, and the default impeccable rule of "≥1.25 ratio between steps" must be respected.

- `display` (16px / 600) — only for the active suggestion text on a focused state, or for any future hero moments. Currently unused; reserved.
- `body` (14px / 400) — primary content: transcript bubbles, suggestion bodies, error messages.
- `caption` (12px / 400) — UI labels visible at all times: connection status, device name in select, button text.
- `eyebrow` (10px / 500 / uppercase / +0.08em tracking) — meta labels above primary content (category, "Used", "Dismissed", "Conversation" header).
- `mono` (12px) — `tabular-nums` only, used for timer and generation latency.

Hierarchy is carried by **weight + scale + role color** in that priority order. Opacity is _not_ a hierarchy mechanism — when in doubt, drop a step in the role color (`text-primary` → `text-secondary` → `text-muted`) instead of inventing an opacity step.

The titlebar uses `eyebrow` styling for the centered "COPILOT" wordmark. Speaker labels in the transcript ("You", "Participant") use `eyebrow` for visual subordination to the actual spoken text.

## Elevation

Three levels only. Strictly orthogonal to color: the elevation system uses the `surface-*` color scale plus a single hairline border treatment.

- **Base (z-0)** — `surface-base`. The window itself. No border, no shadow.
- **Raised (z-1)** — `surface-raised` (or a `bg-white/[0.02]` equivalent for translucent variants like the StatusBar strip). Used for visually grouped regions on the base surface (StatusBar, ControlBar). Separated from base by a 1px hairline at `border-subtle`, never by elevation shadow.
- **Overlay (z-2)** — `surface-overlay` plus a single soft shadow. Used only for the SettingsModal. Backdrop is the page surface dimmed to ~40% opacity black.

Shadow is reserved for modal-class elevation only. Hover states do not use shadow. Focus uses outline (the global `:focus-visible` rule), not glow.

## Components

A small inventory — there are roughly seven distinct interactive elements in the entire app.

The **Start/Stop button** is the only saturated CTA on screen. It uses `state-go` (emerald) at idle and `state-stop` (red) when recording, with a 1px tinted border at the same hue. No gradient. No box-shadow. The size step is generous (`py-2` not `py-1`) because it's the only "real" button — every other button is icon-only chrome.

The **icon buttons** (TitleBar settings/minimize/close, ControlBar refresh, suggestion accept/dismiss/redo) are all the same shape: `padding: 6px`, `rounded-sm`, transparent background, `text-muted` at rest, `text-secondary` on hover with a `bg-white/10` ghost. They never carry a visible border — the icon itself is the affordance. Minimum hit area is 32×32px (enforced once `/impeccable adapt` runs; current state still has some `p-0.5` outliers).

The **select input** (audio device) uses `caption` typography on `surface-raised` background. No custom dropdown chrome — accept the platform's native menu styling, only theme the closed state.

The **transcript bubble** has no background, no border, no card. It is two stacked text rows: a 1-row `eyebrow` label (speaker name + time) and a `body` paragraph below. The visual differentiation between "you" and "the prospect" is carried by the eyebrow color (`emerald-400/70` for "you", a cool violet for the prospect — currently `blue-400/70` and slated for tinting toward `accent-active`).

The **inline AI suggestion** shares the transcript bubble pattern but is indented `ml-6` (24px) from the left edge to mark its assistant authorship. There is no side-stripe, no Sparkles icon, and no panel chrome — distill removed all of these. A single uppercase `eyebrow` label ("QUESTION", "OBJECTION", etc.) sits above the suggestion body in `text-muted`, and the body uses `text-primary` to give the rep something visually weighty to read at a glance.

The **volume meter** is a 1.5px-tall track with a width-animated fill. Color encodes level (warn → go → stop) and is paired with a state icon (`–` / `✓` / `!`) so the encoding is dual. The element has `role="meter"` for screen readers.

## Do's and Don'ts

**Do**
- Use neutrals for chrome; reserve color for state and focus.
- Differentiate transcript voices by typographic role and `eyebrow` color, not by background fill.
- Lead the eye to the **suggestion body**. It is the highest-value pixel on the screen.
- Use `tabular-nums` for any numeric value that updates in place (timer, generation latency).
- Honor `prefers-reduced-motion` on every animated element. This is mandated by PRODUCT.md.
- Pair every color signal with a non-color signal (icon, label, weight).

**Don't**
- Use `border-l-2` (or any side-stripe ≥ 1px) as a colored accent. Impeccable absolute ban.
- Use the Sparkles icon for AI affordances. It is the most over-used AI-tool reflex of 2024–2025.
- Wrap a section in a card just to group it. Cards are the lazy answer; spacing and alignment do the same job.
- Animate `width`, `height`, `padding`, `margin`, or any other layout property. Animate only `opacity` and `transform`.
- Use `animate-bounce` or any elastic easing curve. Use `ease-out-expo` (or `ease-out`) only.
- Add a new accent color to encode a category, status, or type. If a new role is needed, add it to the typographic scale or carry it on the eyebrow label, not on color.
- Use raw hex like `#fff` or `#000`. All neutrals are tinted toward the brand violet hue.
- Stack opacity steps as a hierarchy mechanism (`text-white/85` next to `text-white/80`). Use the role colors instead.
