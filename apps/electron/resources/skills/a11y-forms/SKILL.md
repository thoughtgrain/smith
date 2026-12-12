---
name: "Forms"
description: "Check labels, required fields, errors, autocomplete, time limits and sign-in (WCAG 1.3.1, 1.3.5, 3.3.1, 3.3.2, 3.3.7, 3.3.8, 2.2.1)."
icon: "glyph:file-edit"
---

# Forms

Can a form be completed by anyone? One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- Every field has a visible label tied to it in code, never a placeholder alone.
- Required is marked in text, not color alone; personal fields have autocomplete tokens (1.3.5).
- Errors name the field and the fix, sit next to it (aria-describedby) and are announced when they appear.
- Nothing is asked twice in one flow; sign-in allows paste and password managers (3.3.7, 3.3.8).
- Time limits can be turned off or extended (2.2.1).

## Report

Judge against WCAG 2.2 AA. Report each finding as one line, worst first: **[criterion]** where, what fails, who it stops (keyboard, screen reader, low vision, motion, cognitive), the fix (in code when the code is here). Prefer native HTML over ARIA. When something can't be judged from what's here, mark it **needs a real check** and say how: VoiceOver, keyboard only, 200% zoom, greyscale.

## Reference

GOV.UK Design System form patterns.
