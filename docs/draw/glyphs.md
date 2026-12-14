# Glyphs added for Draw

I drew these in Smith first, straight into `packages/ui/src/components/icons/glyphs.generated.ts`, because Draw needed them before they could go through `thoughtgrain/glyphs`. They follow the library's rules: a 24-unit grid, round caps and joins, 2.5 corner radius, strokes that stay in screen pixels, and fills only in `currentColor`. Where a glyph is filled, the fill means something: the selected layer (layer order) or the result (boolean operations).

To make them permanent, I copy each drawing into `lookout_icons.py` in `thoughtgrain/glyphs`, run `scripts/sync-glyphs.sh` here, and check that the generated table comes out the same. Until then a sync would drop them, so I don't sync before porting.

## `frame`

Frame tool: the board a screen is drawn on.

```svg
<path d="M8 3.5v17"></path><path d="M16 3.5v17"></path><path d="M3.5 8h17"></path><path d="M3.5 16h17"></path>
```

## `square`

Rectangle tool.

```svg
<rect x="4.5" y="4.5" width="15" height="15" rx="3"></rect>
```

## `line`

Line tool.

```svg
<path d="M5 19 19 5"></path>
```

## `pen-nib`

Pen tool: drawing vector paths point by point.

```svg
<path d="M8 4h8l2.5 8L12 20.5 5.5 12Z"></path><path d="M12 20.5v-7"></path><circle cx="12" cy="12" r="1.5"></circle>
```

## `align-left`

Align left edges.

```svg
<path d="M4 3.5v17"></path><rect x="7" y="6" width="13" height="4.5" rx="1.5"></rect><rect x="7" y="13.5" width="8" height="4.5" rx="1.5"></rect>
```

## `align-center-h`

Align horizontal centres.

```svg
<path d="M12 3.5v17"></path><rect x="5.5" y="6" width="13" height="4.5" rx="1.5"></rect><rect x="8" y="13.5" width="8" height="4.5" rx="1.5"></rect>
```

## `align-right`

Align right edges.

```svg
<path d="M20 3.5v17"></path><rect x="4" y="6" width="13" height="4.5" rx="1.5"></rect><rect x="9" y="13.5" width="8" height="4.5" rx="1.5"></rect>
```

## `align-top`

Align top edges.

```svg
<path d="M3.5 4h17"></path><rect x="6" y="7" width="4.5" height="13" rx="1.5"></rect><rect x="13.5" y="7" width="4.5" height="8" rx="1.5"></rect>
```

## `align-center-v`

Align vertical centres.

```svg
<path d="M3.5 12h17"></path><rect x="6" y="5.5" width="4.5" height="13" rx="1.5"></rect><rect x="13.5" y="8" width="4.5" height="8" rx="1.5"></rect>
```

## `align-bottom`

Align bottom edges.

```svg
<path d="M3.5 20h17"></path><rect x="6" y="4" width="4.5" height="13" rx="1.5"></rect><rect x="13.5" y="9" width="4.5" height="8" rx="1.5"></rect>
```

## `distribute-h`

Distribute horizontal spacing.

```svg
<path d="M4 3.5v17"></path><path d="M20 3.5v17"></path><rect x="9.75" y="7" width="4.5" height="10" rx="1.5"></rect>
```

## `distribute-v`

Distribute vertical spacing.

```svg
<path d="M3.5 4h17"></path><path d="M3.5 20h17"></path><rect x="7" y="9.75" width="10" height="4.5" rx="1.5"></rect>
```

## `bring-forward`

Bring forward: the selected (filled) layer moves in front.

```svg
<path d="M6.5 4h6A2.5 2.5 0 0 1 15 6.5V9h-3.5A2.5 2.5 0 0 0 9 11.5V15H6.5A2.5 2.5 0 0 1 4 12.5v-6A2.5 2.5 0 0 1 6.5 4Z"></path><rect x="9" y="9" width="11" height="11" rx="2.5" fill="currentColor"></rect>
```

## `send-backward`

Send backward: the selected (filled) layer moves behind.

```svg
<path d="M6.5 4h6A2.5 2.5 0 0 1 15 6.5V9h-3.5A2.5 2.5 0 0 0 9 11.5V15H6.5A2.5 2.5 0 0 1 4 12.5v-6A2.5 2.5 0 0 1 6.5 4Z" fill="currentColor"></path><rect x="9" y="9" width="11" height="11" rx="2.5"></rect>
```

## `union`

Union: both shapes merged.

```svg
<path d="M6.5 4h6A2.5 2.5 0 0 1 15 6.5V9h2.5A2.5 2.5 0 0 1 20 11.5v6a2.5 2.5 0 0 1-2.5 2.5h-6A2.5 2.5 0 0 1 9 17.5V15H6.5A2.5 2.5 0 0 1 4 12.5v-6A2.5 2.5 0 0 1 6.5 4Z" fill="currentColor"></path>
```

## `subtract`

Subtract: the front shape cut out of the back one.

```svg
<path d="M6.5 4h6A2.5 2.5 0 0 1 15 6.5V9h-3.5A2.5 2.5 0 0 0 9 11.5V15H6.5A2.5 2.5 0 0 1 4 12.5v-6A2.5 2.5 0 0 1 6.5 4Z" fill="currentColor"></path><path d="M9 12v-.5A2.5 2.5 0 0 1 11.5 9h.5M17 9h.5A2.5 2.5 0 0 1 20 11.5v.5M20 17v.5a2.5 2.5 0 0 1-2.5 2.5H17M12 20h-.5A2.5 2.5 0 0 1 9 17.5V17M13.75 9h1.5M20 13.75v1.5M15.25 20h-1.5M9 15.25v-1.5"></path>
```

## `intersect`

Intersect: only where the shapes overlap.

```svg
<path d="M4 7v-.5A2.5 2.5 0 0 1 6.5 4h.5M12 4h.5A2.5 2.5 0 0 1 15 6.5v.5M15 12v.5a2.5 2.5 0 0 1-2.5 2.5H12M7 15h-.5A2.5 2.5 0 0 1 4 12.5V12M8.75 4h1.5M15 8.75v1.5M10.25 15h-1.5M4 10.25v-1.5"></path><path d="M9 12v-.5A2.5 2.5 0 0 1 11.5 9h.5M17 9h.5A2.5 2.5 0 0 1 20 11.5v.5M20 17v.5a2.5 2.5 0 0 1-2.5 2.5H17M12 20h-.5A2.5 2.5 0 0 1 9 17.5V17M13.75 9h1.5M20 13.75v1.5M15.25 20h-1.5M9 15.25v-1.5"></path><path d="M11.5 9H15v3.5a2.5 2.5 0 0 1-2.5 2.5H9v-3.5A2.5 2.5 0 0 1 11.5 9Z" fill="currentColor"></path>
```

## `exclude`

Exclude: both shapes, minus where they overlap.

```svg
<path d="M6.5 4h6A2.5 2.5 0 0 1 15 6.5V9h2.5A2.5 2.5 0 0 1 20 11.5v6a2.5 2.5 0 0 1-2.5 2.5h-6A2.5 2.5 0 0 1 9 17.5V15H6.5A2.5 2.5 0 0 1 4 12.5v-6A2.5 2.5 0 0 1 6.5 4ZM11.5 9H15v3.5a2.5 2.5 0 0 1-2.5 2.5H9v-3.5A2.5 2.5 0 0 1 11.5 9Z" fill="currentColor" fill-rule="evenodd"></path>
```

## `polygon`

Polygon tool: a triangle with rounded corners, the shape the tool starts with.

```svg
<path d="M10.7 4.8a1.5 1.5 0 0 1 2.6 0l7.2 12.9a1.5 1.5 0 0 1-1.3 2.3H4.8a1.5 1.5 0 0 1-1.3-2.3Z"></path>
```

## `arrow-line`

Arrow tool: the line tool's diagonal with an open head, so the two read as a pair.

```svg
<path d="M5 19 19 5"></path><path d="M11 5h8v8"></path>
```

## `brush`

Brush tool: a round brush on a diagonal handle, the bristles swelling into a painted stroke.

```svg
<path d="m12.5 11.5 7-7a1.4 1.4 0 0 1 2 2l-7 7"></path><path d="M9.5 13.5c-2 0-3.5 1.5-3.5 3.5 0 1.2-.6 2-2 2.5 1 .8 2.3 1 3.5 1 2.5 0 4.5-2 4.5-4.5a2.5 2.5 0 0 0-2.5-2.5Z"></path>
```
