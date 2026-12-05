---
name: "Keyboard"
description: "Check that everything works from the keyboard in a sensible order, with no traps, and custom widgets follow their patterns (WCAG 2.1.1, 2.1.2, 2.4.3)."
icon: "glyph:keyboard"
---

# Keyboard

Can it be used without a pointer? One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- Everything works with Tab, Shift-Tab, Return, Space, Escape, and arrows where the pattern expects them.
- No keyboard traps; tab order follows reading order.
- Custom widgets follow their APG pattern (roving tabindex for toolbars, tabs, trees, grids).

## Report

Judge against WCAG 2.2 AA. Report each finding as one line, worst first: **[criterion]** where, what fails, the fix (in code when the code is here). Prefer native HTML over ARIA. When something can't be judged from what's here, mark it **needs a real check** and say how to check it, rather than guessing.

## Reference

WAI-ARIA Authoring Practices Guide.
