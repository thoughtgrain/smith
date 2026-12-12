---
name: "Media"
description: "Check video and audio: captions, transcripts, audio description, controls and autoplay (WCAG 1.2.1, 1.2.2, 1.2.3, 1.2.5, 1.4.2)."
icon: "glyph:play"
---

# Media

Can it be followed without sound, or without sight? One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- Videos with speech have accurate captions; audio-only has a transcript (1.2.1, 1.2.2).
- What only the picture shows is described: audio description, or a text alternative (1.2.3, 1.2.5).
- Players have keyboard-operable, named controls.
- Nothing with sound autoplays; muted autoplay can be paused.

## Report

Judge against WCAG 2.2 AA. Report each finding as one line, worst first: **[criterion]** where, what fails, who it stops (keyboard, screen reader, low vision, motion, cognitive), the fix (in code when the code is here). Prefer native HTML over ARIA. When something can't be judged from what's here, mark it **needs a real check** and say how: VoiceOver, keyboard only, 200% zoom, greyscale.

## Reference

W3C WAI: Making Audio and Video Media Accessible.
