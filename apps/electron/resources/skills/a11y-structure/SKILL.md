---
name: "Structure"
description: "Check headings, landmarks, lists, tables, skip links and page titles (WCAG 1.3.1, 2.4.1, 2.4.2, 2.4.6)."
icon: "glyph:outline"
---

# Structure

Does the markup carry the shape? One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- One h1 and heading levels in order.
- Landmarks (main, nav, header, footer), labelled when there are several of one kind.
- Lists are lists; tables have headers.
- A skip link where navigation repeats; a unique title per view.

## Report

Judge against WCAG 2.2 AA. Report each finding as one line, worst first: **[criterion]** where, what fails, the fix (in code when the code is here). Prefer native HTML over ARIA. When something can't be judged from what's here, mark it **needs a real check** and say how to check it, rather than guessing.

## Reference

WCAG 2.2 Quick Reference.
