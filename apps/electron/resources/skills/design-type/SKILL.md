---
name: "Design: typography"
description: "Check and fix typography: pairing, scale, measure, line height, figures and punctuation, readable for low vision and dyslexia."
icon: "glyph:text"
---

# Design: typography

Type only. One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- A deliberate pairing with a reason; at most two families.
- A modular scale (1.2 to 1.25 in UI, larger for editorial).
- 45 to 75 characters per line; body line-height 1.4 to 1.6, headings tighter.
- Tabular figures in tables; real quotes and dashes; text-wrap: balance on headings and pretty on body, so no one-word last lines.

## Accessibility

- Body text at least 1rem, sizes in rem so zoom and the browser's text size work (1.4.4).
- Left-aligned body, never justified; no long runs of capitals or italics.
- Nothing clips when line-height is 1.5 and letter or word spacing is raised (1.4.12).

## Report

Fit the project's own system: read its tokens, theme and two nearby screens first, and use a token before inventing a value. No generic AI looks (purple gradients, floating white cards, default Inter or Arial, emoji as decoration). Accessibility is part of the design, not a later pass: a change that would fail WCAG 2.2 AA isn't made, however good it looks. Report the 1 to 5 changes that matter most: what, where, why, the WCAG criterion it keeps or fixes when one applies, then the change (a diff or exact values).

## Reference

Practical Typography (Matthew Butterick); WCAG 2.2 Understanding 1.4.12.
