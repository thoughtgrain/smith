---
name: "Focus"
description: "Check focus visibility and management: visible rings, nothing hidden under sticky bars, focus into and back from dialogs, never lost (WCAG 2.4.7, 2.4.11, 2.4.13, 3.2.1)."
icon: "glyph:focus"
---

# Focus

Can you always see where you are? One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- :focus-visible always shows a clear ring, 2 px or more at 3:1.
- The focused item is never hidden behind sticky headers or footers.
- Opening a dialog moves focus in; closing returns it to the trigger.
- Deleting or re-rendering never drops focus to the page body.
- Focusing something never changes the page by itself (3.2.1).

## Report

Judge against WCAG 2.2 AA. Report each finding as one line, worst first: **[criterion]** where, what fails, who it stops (keyboard, screen reader, low vision, motion, cognitive), the fix (in code when the code is here). Prefer native HTML over ARIA. When something can't be judged from what's here, mark it **needs a real check** and say how: VoiceOver, keyboard only, 200% zoom, greyscale.

## Reference

WCAG 2.2 Understanding 2.4.11.
