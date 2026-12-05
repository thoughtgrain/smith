---
name: "Not color alone"
description: "Check that no meaning depends on color alone: status, required, errors, chart series, selection (WCAG 1.4.1)."
icon: "glyph:palette"
---

# Not color alone

Would it make sense in greyscale? One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- Status, required fields, errors, chart series and selected states each also carry a word, icon, pattern or shape.
- Check it by viewing in greyscale.

## Report

Judge against WCAG 2.2 AA. Report each finding as one line, worst first: **[criterion]** where, what fails, the fix (in code when the code is here). Prefer native HTML over ARIA. When something can't be judged from what's here, mark it **needs a real check** and say how to check it, rather than guessing.

## Reference

WCAG 2.2 Understanding 1.4.1.
