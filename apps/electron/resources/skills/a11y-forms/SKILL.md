---
name: "Forms"
description: "Check form labels, required fields, errors and sign-in (WCAG 1.3.1, 3.3.1, 3.3.2, 3.3.7, 3.3.8)."
icon: "glyph:file-edit"
---

# Forms

Can a form be completed by anyone? One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- Every field has a visible label tied to it in code.
- Required is marked in text, not color alone.
- Errors name the field and the fix, and are announced when they appear.
- Nothing is asked twice in one flow; sign-in allows paste and password managers.

## Report

Judge against WCAG 2.2 AA. Report each finding as one line, worst first: **[criterion]** where, what fails, the fix (in code when the code is here). Prefer native HTML over ARIA. When something can't be judged from what's here, mark it **needs a real check** and say how to check it, rather than guessing.

## Reference

GOV.UK Design System form patterns.
