---
name: "Design: motion"
description: "Check and fix animation: purpose, duration, easing, transform-only, and reduced motion."
icon: "glyph:tempo"
---

# Design: motion

Motion only. One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- Every animation explains something: where it came from, what changed, what is loading.
- 120 to 250 ms for UI, up to 400 ms for large surfaces; ease-out in, ease-in out.
- Animate transform and opacity only.
- prefers-reduced-motion gets a cross-fade or nothing; nothing loops at the edge of vision.

## Report

Fit the project's own system: read its tokens, theme and two nearby screens first, and use a token before inventing a value. No generic AI looks (purple gradients, floating white cards, default Inter or Arial, emoji as decoration). Never trade contrast, focus visibility, target size or non-color meaning for looks. Report the 1 to 5 changes that matter most: what, where, why, then the change (a diff or exact values).

## Reference

Impeccable's animate command; Material motion guidance.
