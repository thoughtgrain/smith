---
name: "Status announcements"
description: "Check that status messages (saved, copied, results, errors) reach screen readers without moving focus (WCAG 4.1.3)."
icon: "glyph:broadcast"
---

# Status announcements

Do changes get announced? One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- Saved, copied, result counts and errors go through a live region, without stealing focus.
- role=status for polite messages, role=alert only for urgent ones.

## Report

Judge against WCAG 2.2 AA. Report each finding as one line, worst first: **[criterion]** where, what fails, the fix (in code when the code is here). Prefer native HTML over ARIA. When something can't be judged from what's here, mark it **needs a real check** and say how to check it, rather than guessing.

## Reference

WCAG 2.2 Understanding 4.1.3.
