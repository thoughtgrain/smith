---
name: "Target size"
description: "Check pointer and touch target sizes and drag alternatives (WCAG 2.5.8, 2.5.7)."
icon: "glyph:target"
---

# Target size

Can it be hit? One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- Pointer targets at least 24 by 24 CSS px, or spaced so a 24 px circle around each touches no other.
- Aim for 44 px on touch.
- Anything done by dragging also works with single clicks or taps.

## Report

Judge against WCAG 2.2 AA. Report each finding as one line, worst first: **[criterion]** where, what fails, the fix (in code when the code is here). Prefer native HTML over ARIA. When something can't be judged from what's here, mark it **needs a real check** and say how to check it, rather than guessing.

## Reference

WCAG 2.2 Understanding 2.5.8.
