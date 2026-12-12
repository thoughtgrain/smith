---
name: "Web: page metadata"
description: "Check and fix page titles, descriptions, canonical URLs, Open Graph and social cards, icons and lang. Use before shipping a page."
icon: "glyph:globe"
---

# Web: page metadata

What a page says about itself. One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

- One title and description per page, from one place, no duplicates; titles short and in one format.
- canonical, og:url and the real URL agree; noindex only for private, staging or duplicate pages.
- Shareable pages: og:title, og:description and an og:image with an absolute URL; twitter:card summary_large_image.
- A favicon, apple-touch-icon and theme-color; a manifest only if referenced.
- html lang set; hreflang only for pages that exist; JSON-LD only for what the page renders.

## Report

Follow the project's own metadata pattern (a framework's metadata API, a head component or plain tags) and change nothing else. Report each finding as one line, worst first: where, what's wrong, the fix. Never invent facts for structured data: no ratings, prices or reviews the page doesn't show.

## Reference

ibelick's fixing-metadata skill (github.com/ibelick/skills, MIT).
