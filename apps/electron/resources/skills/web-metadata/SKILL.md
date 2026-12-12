---
name: "Web: page metadata"
description: "Check and fix page titles, descriptions, canonical URLs, Open Graph and social cards, icons, lang and the viewport. Use before shipping a page."
icon: "glyph:globe"
---

# Web: page metadata

What a page says about itself. One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- One title and description per page, from one place, no duplicates; titles short and in one format.
- canonical, og:url and the real URL agree; noindex only for private, staging or duplicate pages.
- Shareable pages: og:title, og:description and an og:image with an absolute URL; twitter:card summary_large_image.
- A favicon, apple-touch-icon and theme-color; a manifest only if referenced; JSON-LD only for what the page renders.

## Accessibility

- Each title says what the page is, page first and site second; it's the first thing a screen reader announces (2.4.2).
- html lang is set to the page's language (3.1.1); og:image has og:image:alt.
- The viewport never blocks zoom: no maximum-scale=1 or user-scalable=no (1.4.4).

## Report

Follow the project's own metadata pattern (a framework's metadata API, a head component or plain tags) and change nothing else. Report each finding as one line, worst first: where, what's wrong, the fix, with the WCAG criterion when it's an accessibility one. Never invent facts for structured data: no ratings, prices or reviews the page doesn't show.

## Reference

ibelick's fixing-metadata skill (github.com/ibelick/skills, MIT).
