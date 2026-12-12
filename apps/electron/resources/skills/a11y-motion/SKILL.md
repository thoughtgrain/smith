---
name: "Motion and flashing"
description: "Check reduced-motion support, pausable movement, flashing and autoplaying sound (WCAG 2.2.2, 2.3.1, 2.3.3, 1.4.2)."
icon: "glyph:pause"
---

# Motion and flashing

Is movement safe and stoppable? One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- prefers-reduced-motion is honoured.
- Anything moving for over 5 seconds can be paused.
- Nothing flashes more than three times a second.
- Parallax and zooming transitions have a reduced alternative.
- Sound that plays on its own for over 3 seconds can be stopped (1.4.2).

## Report

Judge against WCAG 2.2 AA. Report each finding as one line, worst first: **[criterion]** where, what fails, who it stops (keyboard, screen reader, low vision, motion, cognitive), the fix (in code when the code is here). Prefer native HTML over ARIA. When something can't be judged from what's here, mark it **needs a real check** and say how: VoiceOver, keyboard only, 200% zoom, greyscale.

## Reference

WCAG 2.2 Understanding 2.3.3.
