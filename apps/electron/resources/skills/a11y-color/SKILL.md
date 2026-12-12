---
name: "Not color alone"
description: "Check that no meaning depends on color alone: status, required, errors, links in text, chart series, selection (WCAG 1.4.1)."
icon: "glyph:palette"
---

# Not color alone

Would it make sense in greyscale? One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- Status, required fields, errors, chart series and selected states each also carry a word, icon, pattern or shape.
- Links in body text are underlined, or differ by 3:1 and change on focus and hover.
- Check it by viewing in greyscale and with a color-blindness filter.

## Report

Judge against WCAG 2.2 AA. Report each finding as one line, worst first: **[criterion]** where, what fails, who it stops (keyboard, screen reader, low vision, motion, cognitive), the fix (in code when the code is here). Prefer native HTML over ARIA. When something can't be judged from what's here, mark it **needs a real check** and say how: VoiceOver, keyboard only, 200% zoom, greyscale.

## Reference

WCAG 2.2 Understanding 1.4.1.
