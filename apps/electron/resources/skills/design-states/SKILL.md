---
name: "Design: states"
description: "List every state a component can be in and design the missing ones (loading, empty, error, overflow, zoom), heard as well as seen."
icon: "glyph:circle-progress"
---

# Design: states

Every state, accounted for. One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- List them: default, hover, focus-visible, active, selected, disabled, loading, empty, error, success, overflowing, right-to-left, 200% zoom, forced colors.
- Mark each as designed or missing, and design the missing ones.

## Accessibility

- Each state has a non-visual side: aria-pressed, aria-selected, aria-busy, aria-invalid, or a status message (4.1.2, 4.1.3).
- Loading and success are announced without moving focus; errors are tied to their field.
- A disabled control explains why somewhere, or stays enabled and explains on use.

## Report

Fit the project's own system: read its tokens, theme and two nearby screens first, and use a token before inventing a value. No generic AI looks (purple gradients, floating white cards, default Inter or Arial, emoji as decoration). Accessibility is part of the design, not a later pass: a change that would fail WCAG 2.2 AA isn't made, however good it looks. Report the 1 to 5 changes that matter most: what, where, why, the WCAG criterion it keeps or fixes when one applies, then the change (a diff or exact values).

## Reference

Vercel's Web Interface Guidelines.
