---
name: "Reflow and zoom"
description: "Check 320 px width, 200% zoom and raised text spacing without loss or sideways scrolling (WCAG 1.4.10, 1.4.4, 1.4.12)."
icon: "glyph:zoom-in"
---

# Reflow and zoom

Does it survive zoom? One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- Works at 320 CSS px wide and 200% zoom with no horizontal scroll.
- Line-height 1.5 and letter-spacing 0.12 em clip nothing.

## Report

Judge against WCAG 2.2 AA. Report each finding as one line, worst first: **[criterion]** where, what fails, the fix (in code when the code is here). Prefer native HTML over ARIA. When something can't be judged from what's here, mark it **needs a real check** and say how to check it, rather than guessing.

## Reference

WCAG 2.2 Understanding 1.4.10.
