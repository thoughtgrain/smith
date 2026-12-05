---
name: "Design: states"
description: "List every state a component can be in and design the missing ones (loading, empty, error, overflow, zoom)."
icon: "glyph:circle-progress"
---

# Design: states

Every state, accounted for. One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- List them: default, hover, focus-visible, active, selected, disabled, loading, empty, error, success, overflowing, right-to-left, 200% zoom.
- Mark each as designed or missing, and design the missing ones.

## Report

Fit the project's own system: read its tokens, theme and two nearby screens first, and use a token before inventing a value. No generic AI looks (purple gradients, floating white cards, default Inter or Arial, emoji as decoration). Never trade contrast, focus visibility, target size or non-color meaning for looks. Report the 1 to 5 changes that matter most: what, where, why, then the change (a diff or exact values).

## Reference

Vercel's Web Interface Guidelines.
