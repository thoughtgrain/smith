---
name: "Design: quieter"
description: "Tone down a screen that is too loud: fewer colors, borders, shadows and accents, one clear focal point, without losing contrast or structure."
icon: "glyph:minus-circle"
---

# Design: quieter

For screens that shout. One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- In this order, stopping when it reads calmly: remove a color, remove a border or shadow, drop one font weight, merge competing accents into one.
- Separate figure from ground with contrast and space, not decoration.
- Keep exactly one focal point.

## Accessibility

- Quieter never means fainter text: muted text still meets 4.5:1 (1.4.3).
- A removed border or shadow can't take a control's edge with it: inputs and buttons keep a 3:1 boundary (1.4.11).
- Headings that lose weight stay headings in the markup.

## Report

Fit the project's own system: read its tokens, theme and two nearby screens first, and use a token before inventing a value. No generic AI looks (purple gradients, floating white cards, default Inter or Arial, emoji as decoration). Accessibility is part of the design, not a later pass: a change that would fail WCAG 2.2 AA isn't made, however good it looks. Report the 1 to 5 changes that matter most: what, where, why, the WCAG criterion it keeps or fixes when one applies, then the change (a diff or exact values).

## Reference

Impeccable's quieter command (impeccable.style).
