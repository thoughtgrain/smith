---
name: "Design: distill"
description: "Strip a screen down to what its task needs: remove, merge or move behind disclosure anything the user would not miss."
icon: "glyph:filter"
---

# Design: distill

Less, until the task is obvious. One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- For each element ask: would the user miss it?
- Remove it, merge it with a neighbour, or move it behind disclosure.
- Report what was removed and where it went.

## Accessibility

- Labels, headings and instructions that screen reader users rely on stay, visually hidden if they must (1.3.1, 3.3.2).
- Anything behind disclosure is reachable by keyboard and announces its state (aria-expanded).
- Fewer choices help everyone; never hide the way out (Cancel, Back, Undo).

## Report

Fit the project's own system: read its tokens, theme and two nearby screens first, and use a token before inventing a value. No generic AI looks (purple gradients, floating white cards, default Inter or Arial, emoji as decoration). Accessibility is part of the design, not a later pass: a change that would fail WCAG 2.2 AA isn't made, however good it looks. Report the 1 to 5 changes that matter most: what, where, why, the WCAG criterion it keeps or fixes when one applies, then the change (a diff or exact values).

## Reference

Impeccable's distill command (impeccable.style).
