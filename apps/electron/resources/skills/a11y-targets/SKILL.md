---
name: "Targets and pointers"
description: "Check target sizes, drag alternatives and pointer gestures (WCAG 2.5.8, 2.5.7, 2.5.1, 2.5.2)."
icon: "glyph:target"
---

# Targets and pointers

Can it be hit, by any pointer? One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- Pointer targets at least 24 by 24 CSS px, or spaced so a 24 px circle around each touches no other.
- Aim for 44 px on touch.
- Anything done by dragging also works with single clicks or taps (2.5.7).
- Multi-finger or path gestures have a single-pointer way too (2.5.1).
- Actions fire on release, so a slip can be cancelled by moving off (2.5.2).

## Report

Judge against WCAG 2.2 AA. Report each finding as one line, worst first: **[criterion]** where, what fails, who it stops (keyboard, screen reader, low vision, motion, cognitive), the fix (in code when the code is here). Prefer native HTML over ARIA. When something can't be judged from what's here, mark it **needs a real check** and say how: VoiceOver, keyboard only, 200% zoom, greyscale.

## Reference

WCAG 2.2 Understanding 2.5.8.
