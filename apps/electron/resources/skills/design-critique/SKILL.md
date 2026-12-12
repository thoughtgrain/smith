---
name: "Design critique"
description: "Review a screen or component for hierarchy, clarity, consistency, craft, access and character, and name the one fix that matters most. Use for \"what do you think of this design\"."
icon: "glyph:eye"
---

# Design critique

A review, not a rewrite. One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- Score 1 to 5, one sentence each: hierarchy (is the first thing seen the most important?), clarity (can a newcomer tell what to do?), consistency (does it belong with the rest?), craft (alignment, rhythm, edges), access (can someone on a keyboard, a screen reader or at 200% zoom do the same?), character (would anyone remember it?).
- Name the single biggest problem and which skill fixes it (a design-* or an a11y-* one).

## Accessibility

- Access is scored like the rest, never as a footnote: a 1 there caps the whole review.
- Look for the quick tells: a missing focus ring, light grey text, meaning carried by color, icon buttons with no label.

## Report

Fit the project's own system: read its tokens, theme and two nearby screens first, and use a token before inventing a value. No generic AI looks (purple gradients, floating white cards, default Inter or Arial, emoji as decoration). Accessibility is part of the design, not a later pass: a change that would fail WCAG 2.2 AA isn't made, however good it looks. Report the 1 to 5 changes that matter most: what, where, why, the WCAG criterion it keeps or fixes when one applies, then the change (a diff or exact values).

## Reference

Refactoring UI (Wathan and Schoger); WCAG 2.2 Quick Reference.
