---
name: "Contrast"
description: "Check text and UI contrast in both themes and every state (WCAG 1.4.3, 1.4.11)."
icon: "glyph:moon"
---

# Contrast

Is everything readable? One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- Text 4.5:1; large text (24 px, or 18.66 px bold) 3:1.
- Component edges, focus rings and meaningful icons 3:1 against what is next to them.
- Both themes, plus hover, selected and placeholder text people rely on.
- Text over images or gradients measured at the worst spot.
- forced-colors mode keeps focus and edges visible.

## Report

Judge against WCAG 2.2 AA. Report each finding as one line, worst first: **[criterion]** where, what fails, who it stops (keyboard, screen reader, low vision, motion, cognitive), the fix (in code when the code is here). Prefer native HTML over ARIA. When something can't be judged from what's here, mark it **needs a real check** and say how: VoiceOver, keyboard only, 200% zoom, greyscale.

## Reference

WCAG 2.2 Understanding 1.4.3 and 1.4.11.
