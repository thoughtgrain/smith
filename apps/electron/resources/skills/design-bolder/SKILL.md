---
name: "Design: bolder"
description: "Give a safe, generic screen one decisive move (type scale, one accent, asymmetric layout or a signature detail) that everyone can still use."
icon: "glyph:star"
---

# Design: bolder

For screens nobody would remember. One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- Make one move, not five: a type scale with real contrast, one committed accent, an asymmetric layout, or one distinctive detail that becomes the signature.
- Say which move and why it fits the brand.

## Accessibility

- Big display type still reflows at 320 px and 200% zoom (1.4.10); size it in rem with clamp, not vw alone.
- Text on the new accent meets 4.5:1 in both themes.
- An asymmetric layout keeps reading and focus order matching what's seen (1.3.2, 2.4.3); a moving signature has a reduced-motion version.

## Report

Fit the project's own system: read its tokens, theme and two nearby screens first, and use a token before inventing a value. No generic AI looks (purple gradients, floating white cards, default Inter or Arial, emoji as decoration). Accessibility is part of the design, not a later pass: a change that would fail WCAG 2.2 AA isn't made, however good it looks. Report the 1 to 5 changes that matter most: what, where, why, the WCAG criterion it keeps or fixes when one applies, then the change (a diff or exact values).

## Reference

Impeccable's bolder command (impeccable.style).
