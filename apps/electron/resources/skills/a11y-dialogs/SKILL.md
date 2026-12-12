---
name: "Dialogs"
description: "Check modal dialogs: role and label, focus trap, Escape, inert background, focus return."
icon: "glyph:window"
---

# Dialogs

Does the dialog behave? One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- dialog element, or role=dialog with aria-modal, labelled by its heading.
- Focus is trapped while open; Escape closes it.
- The background is inert.
- Focus returns to the trigger on close.
- Destructive confirmations name the action on the button ("Delete 3 files"), never just OK.

## Report

Judge against WCAG 2.2 AA. Report each finding as one line, worst first: **[criterion]** where, what fails, who it stops (keyboard, screen reader, low vision, motion, cognitive), the fix (in code when the code is here). Prefer native HTML over ARIA. When something can't be judged from what's here, mark it **needs a real check** and say how: VoiceOver, keyboard only, 200% zoom, greyscale.

## Reference

WAI-ARIA Authoring Practices: Dialog (Modal) pattern.
