---
name: "Accessible names"
description: "Check that buttons, links, fields, dialogs and images have accessible names and meaningful link text (WCAG 4.1.2, 1.1.1, 2.4.4, 2.5.3)."
icon: "glyph:tag"
---

# Accessible names

Can every control be named? One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- Every button, link, field and dialog has an accessible name; icon-only controls get aria-label or visually hidden text.
- Images have alt, and alt="" when decorative; SVG icons next to text are aria-hidden.
- Link text makes sense out of context: no "click here" or bare "more".
- The visible label is part of the accessible name, at the start (2.5.3).
- Roles and states are real: a div that acts as a button is a button (4.1.2).

## Report

Judge against WCAG 2.2 AA. Report each finding as one line, worst first: **[criterion]** where, what fails, who it stops (keyboard, screen reader, low vision, motion, cognitive), the fix (in code when the code is here). Prefer native HTML over ARIA. When something can't be judged from what's here, mark it **needs a real check** and say how: VoiceOver, keyboard only, 200% zoom, greyscale.

## Reference

WCAG 2.2 Quick Reference; Inclusive Components (Heydon Pickering).
