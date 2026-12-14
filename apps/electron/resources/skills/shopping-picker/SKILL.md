---
name: "Shopping: picker"
description: "Build a picker: a Smith page made for one buying decision (compare table, side by side or ranked shortlist) that Shopping lists and can freeze into a price watch."
icon: "glyph:tag"
---

# Shopping: picker

A page for one decision. Shopping lists it under Pickers and can freeze it into a price watch.

## Make it

- create_page, kind "live", named for the decision ("Rain boots under $150"); read pages.md for the bridge.
- write_page_data with set.shopping = { kind: "picker", question, products: [{ id, title, store, url, price, currency, note }] }: id in lower-case letters, digits and hyphens, at most 40 products. Shopping reads only this value, so the page shows exactly these.
- Render from the snapshot's kv.shopping, and show history from series price.<id> when it exists, so price checks show up.

## Layout

- Fit the decision: a compare table for specs, side by side for two or three, a ranked shortlist with reasons for more.
- Text only: no remote images, fonts or scripts. Prices with their currency, store names in words, each store URL as text (Shopping's board links to it).

## Accessibility

- A real table with th scope for comparisons, otherwise a heading per product.
- A price change shows an arrow and the amount, never color alone; 4.5:1 text, visible focus, 24 px targets.
