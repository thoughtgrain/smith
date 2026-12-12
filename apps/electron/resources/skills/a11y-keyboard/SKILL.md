---
name: "Keyboard"
description: "Check that everything works from the keyboard in a sensible order, with no traps, custom widgets follow their patterns, and hover content can be dismissed (WCAG 2.1.1, 2.1.2, 2.1.4, 2.4.3, 1.4.13)."
icon: "glyph:keyboard"
---

# Keyboard

Can it be used without a pointer? One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- Everything works with Tab, Shift-Tab, Return, Space, Escape, and arrows where the pattern expects them.
- No keyboard traps; tab order follows reading order.
- Custom widgets follow their APG pattern (roving tabindex for toolbars, tabs, trees, grids).
- One-key shortcuts can be turned off or remapped (2.1.4).
- Tooltips and hover cards open on focus too, stay while hovered, and Escape dismisses them (1.4.13).

## Report

Judge against WCAG 2.2 AA. Report each finding as one line, worst first: **[criterion]** where, what fails, who it stops (keyboard, screen reader, low vision, motion, cognitive), the fix (in code when the code is here). Prefer native HTML over ARIA. When something can't be judged from what's here, mark it **needs a real check** and say how: VoiceOver, keyboard only, 200% zoom, greyscale.

## Reference

WAI-ARIA Authoring Practices Guide.
