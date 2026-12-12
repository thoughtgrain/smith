---
name: "Design: motion performance"
description: "Find and fix janky animation: layout thrashing, scroll handlers, big blurs, stray will-change. Use when motion stutters."
icon: "glyph:tempo"
---

# Design: motion performance

Smooth, not just pretty. One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- Animate transform and opacity; paint or layout properties only on small, isolated elements.
- Read layout once, then write: no reads and writes interleaved in a frame (FLIP for layout-like moves).
- No animation driven by scroll events: scroll-driven timelines, or IntersectionObserver to start and pause.
- Loops stop off screen; every requestAnimationFrame loop has a way to end.
- will-change only during an animation; blur small and short; one animation system per component.

## Accessibility

- The reduced-motion path is fast too: it removes the work, not just shortens it.
- Jank on a slow Mac or with VoiceOver running is a bug, not a slow machine: test there.

## Report

Fit the project's own system: read its tokens, theme and two nearby screens first, and use a token before inventing a value. No generic AI looks (purple gradients, floating white cards, default Inter or Arial, emoji as decoration). Accessibility is part of the design, not a later pass: a change that would fail WCAG 2.2 AA isn't made, however good it looks. Report the 1 to 5 changes that matter most: what, where, why, the WCAG criterion it keeps or fixes when one applies, then the change (a diff or exact values).

## Reference

ibelick's fixing-motion-performance skill (github.com/ibelick/skills, MIT).
