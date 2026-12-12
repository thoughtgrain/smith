---
name: "Design: motion"
description: "Check and fix animation: purpose, duration, easing, transform-only, and a safe version for people who need less motion."
icon: "glyph:tempo"
---

# Design: motion

Motion only. One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- Every animation explains something: where it came from, what changed, what is loading.
- 120 to 250 ms for UI, up to 400 ms for large surfaces; ease-out in, ease-in out.
- Animate transform and opacity only.

## Accessibility

- prefers-reduced-motion gets a cross-fade or nothing; parallax, zoom and large slides always go (2.3.3).
- Anything moving for over 5 seconds can be paused; nothing flashes more than three times a second (2.2.2, 2.3.1).
- Animation never moves or hides the focused element.

## Report

Fit the project's own system: read its tokens, theme and two nearby screens first, and use a token before inventing a value. No generic AI looks (purple gradients, floating white cards, default Inter or Arial, emoji as decoration). Accessibility is part of the design, not a later pass: a change that would fail WCAG 2.2 AA isn't made, however good it looks. Report the 1 to 5 changes that matter most: what, where, why, the WCAG criterion it keeps or fixes when one applies, then the change (a diff or exact values).

## Reference

Impeccable's animate command; Material motion guidance; WCAG 2.2 Understanding 2.3.3.
