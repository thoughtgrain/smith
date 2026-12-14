# Draw and Figma, line by line

This is the list I'm building Draw against: Figma Design's features, one line each, with where Draw stands. **Have** means it works today, **Part** means some of it works (the note says what's missing), **Build** means it doesn't exist yet. The **Order** column is the round I'm building it in (below the table). A few rows are **Skip**: Figma features that depend on Figma's cloud, which a local-first app on one Mac doesn't need, each with what stands in for it.

The AI part is the one place Draw goes past Figma on purpose: Claude Design in Figma, inside Smith. A drawing is something a chat can read and change, and the AI panel in the editor asks a model for a screen, a variation or an edit, and applies it as ordinary undoable edits.

## Canvas and navigation

| Feature | Draw | Order | Note |
|---|---|---|---|
| Infinite canvas, pan (Space, H, scroll), zoom (pinch, Cmd-scroll, +/−) | Have | | |
| Zoom to fit, to selection, to 100% (Shift-1, Shift-2, Shift-0) | Have | | Figma's Shift keys, plus 0, 1, 2 as before |
| Pages | Have | | |
| Floating toolbar (UI3) | Have | | Tools at the bottom centre, over the canvas, with Ask Claude at the end |
| Rulers and dragged-out guides | Build | 3 | |
| Pixel grid and snap to pixel | Part | 3 | Snaps to whole pixels; no drawn grid at high zoom |
| Smart guides while moving | Have | | |
| Measure distances (Option hover) | Have | | Redlines from the selection to the layer under the pointer; always on in Dev Mode |
| Spacing handles between selected layers (smart selection) | Build | 4 | |
| Minimap | Skip | | Figma doesn't have one either |
| Outline mode (Cmd-Y) | Build | 3 | |

## Layers and selection

| Feature | Draw | Order | Note |
|---|---|---|---|
| Layers panel, tree, rename, reorder by drag | Part | 2 | Rename and keyboard reorder work; drag to reorder in the tree is missing |
| Hide, lock | Have | | |
| Select matching layers, select all with same fill | Build | 4 | |
| Deep select (Cmd-click), select parent (Shift-Return) | Part | 2 | Cmd-click works; Shift-Return added |
| Group, ungroup, frame selection (Cmd-Opt-G) | Have | | |
| Multi-edit (change a property on many layers) | Have | | |
| Find and replace text, batch rename | Build | 4 | |

## Shapes and drawing

| Feature | Draw | Order | Note |
|---|---|---|---|
| Frame, rectangle, ellipse, line, text, image | Have | | |
| Polygon and star tools | Part | 3 | In the shape menu; they make editable paths, so sides and points aren't settings yet |
| Arrow (line with arrowhead ends) | Part | 3 | Shift-L draws a line with an open head; end caps as a stroke setting still to do |
| Pen, curves, vector networks, bend tool | Have | | Network edits, branches, fills per area |
| Pencil (freehand) | Have | | Shift-P; the stroke is simplified and smoothed into an editable path |
| Boolean operations | Have | | Union, subtract, intersect, exclude |
| Flatten, outline stroke | Build | 3 | |
| Corner radius, per corner | Have | | |
| Corner smoothing (squircle) | Build | 3 | |
| Arc / ellipse sweep and ratio | Build | 5 | |
| Masks (use as mask) | Build | 3 | |
| Scale tool (K), proportional resize | Part | 3 | Shift keeps the ratio; K scales strokes, text and effects too |

## Properties

| Feature | Draw | Order | Note |
|---|---|---|---|
| Position, size, rotation as fields | Have | | |
| Constraints (left, right, left and right, centre, scale) | Build | 2 | So a frame's children respond when it resizes |
| Clip content | Part | 2 | Frames always clip; becomes a switch |
| Layer opacity | Have | | |
| Blend modes (layer and fill) | Part | 2 | Layer blend modes done (all 16, canvas, SVG and CSS); per-fill blend still to do |
| Multiple fills and strokes | Have | | |
| Solid, linear, radial fills | Have | | |
| Angular and diamond gradients | Build | 2 | |
| Mesh gradient | Have | | Draw's own; Figma has none |
| Image fill (fill, fit, crop, tile) | Build | 2 | Images are layers today, not fills |
| Stroke align (inside, centre, outside) | Have | | Closed shapes; open paths stay centred, as in Figma |
| Per-side strokes | Build | 3 | |
| Dashes, caps, joins | Have | | |
| Drop shadow, inner shadow | Have | | Several per layer, with spread; SVG filters on the canvas and in SVG, box-shadow in CSS |
| Layer blur, background blur | Part | 2 | Layer blur everywhere; background blur exports as backdrop-filter but the canvas can't draw it yet |

## Auto layout and grids

| Feature | Draw | Order | Note |
|---|---|---|---|
| Auto layout: direction, gap, padding, alignment, wrap | Have | | Shift-A |
| Hug, fill, fixed sizing | Have | | |
| Absolute position inside auto layout | Have | | |
| Space between (auto gap) | Have | | |
| Min and max width and height | Build | 2 | |
| Stroke included in layout, canvas stacking order | Build | 4 | |
| Text baseline alignment | Build | 4 | |
| Grid auto layout (rows and columns, spans) | Build | 2 | Figma's newest layout; exports as CSS grid |
| Layout grids on frames: columns, rows, square grid | Have | | Drawn over the frame, snapped to, Ctrl-G toggles them |

## Text

| Feature | Draw | Order | Note |
|---|---|---|---|
| Font family, weight, size, line height, letter spacing, alignment | Have | | |
| Font picker with the Mac's installed fonts and search | Build | 2 | |
| Auto width, auto height, fixed | Have | | |
| Vertical alignment in a fixed box | Build | 2 | |
| Paragraph spacing, indentation | Build | 3 | |
| Case (upper, lower, title, small caps), decoration (underline, strike) | Build | 2 | |
| Lists (bulleted, numbered) | Build | 3 | |
| Truncation with ellipsis, max lines | Build | 3 | |
| Mixed styles inside one text layer | Build | 5 | |
| OpenType features | Build | 5 | |

## Illustration (Figma Draw)

| Feature | Draw | Order | Note |
|---|---|---|---|
| Brush tool (B) with a brush bar picked before drawing | Have | | Preview of each brush drawn by the real geometry |
| Stretch brushes | Have | | Taper, ink, marker, calligraphy, charcoal: ribbons whose width follows the brush's profile |
| Scatter brushes | Have | | Dots, stars, leaves, confetti, sparkles; spacing, size and turn jitter, seeded so exports match |
| Dynamic strokes (hand-drawn wobble) | Have | | Seeded noise along the line; ends stay put |
| Brushes on any stroke | Part | 3 | Path layers today; rectangles and ellipses next (their outline as a network) |
| Custom brushes from a drawn shape | Build | 3 | |
| Variable width tool | Build | 3 | Drag widths at points along a stroke |
| Pattern fill | Have | | Eight built-in tiles, or any layer on the canvas as the tile (live, loop-guarded); colour, background, size, angle |
| Noise effect (mono, duo) | Have | | SVG filter on the canvas and SVG; a grain layer in CSS |
| Texture effect | Have | | Displacement in SVG; CSS has no equivalent, so the export says so |
| Progressive blur | Build | 3 | |
| Text on a path | Build | 4 | |
| Repeats (linear, radial) | Build | 4 | |
| Shape builder | Build | 4 | |
| Lasso selection | Build | 3 | |
| Draw from SVG path data (chat) | Have | | `draw_add` takes `d`, brushes, patterns, noise and texture, so a chat can illustrate |

## Components, styles and variables

| Feature | Draw | Order | Note |
|---|---|---|---|
| Create component, instances | Build | 3 | |
| Overrides kept across updates, reset overrides | Build | 3 | |
| Detach instance, go to main component | Build | 3 | |
| Variants, component sets | Build | 4 | |
| Component properties (boolean, text, instance swap, variant) | Build | 4 | |
| Nested instances, instance swap | Build | 4 | |
| Assets panel, local library | Build | 3 | |
| Team libraries, publishing | Skip | | Drawings in a workspace share components instead |
| Color, text, effect and grid styles | Build | 3 | |
| Variables (color, number, string, boolean), collections, modes | Build | 4 | Light and dark modes; exports as CSS custom properties |

## Prototyping and presenting

| Feature | Draw | Order | Note |
|---|---|---|---|
| Connections between frames, triggers (click, hover, drag, after delay) | Build | 5 | |
| Actions: navigate, overlay, scroll to, back, open link | Build | 5 | |
| Transitions: instant, dissolve, move, push, smart animate | Build | 5 | |
| Scrolling and fixed elements | Build | 5 | |
| Presentation view | Build | 5 | In a Smith window, from the frame |
| Device frames | Build | 5 | |

## Inspect, code and export

| Feature | Draw | Order | Note |
|---|---|---|---|
| Export PNG, SVG at scales | Have | | |
| Export JPG, PDF | Build | 3 | |
| Per-layer export settings (several formats and suffixes) | Build | 3 | |
| Copy as PNG, SVG, CSS | Part | 2 | SVG, HTML and CSS; PNG to the clipboard added |
| Dev Mode: inspect a layer's CSS, spacing and assets | Have | | Shift-D: read-only canvas with redlines, and an Inspect panel (box model, layout, type, colours, the layer's own CSS, full HTML and CSS, export) |
| Code Connect, Dev Mode plugins | Skip | | Workbench takes a frame to code |

## Collaboration and files

| Feature | Draw | Order | Note |
|---|---|---|---|
| Multiplayer editing, cursors | Skip | | One person on one Mac; the file is a plain JSON in the workspace |
| Comments on the canvas | Build | 4 | Stored in the drawing, and a chat can answer them |
| Version history, named versions, restore | Build | 3 | Git-like snapshots in the drawing's folder |
| Branching and merging | Skip | | The workspace's own git covers it |
| Plugins and widgets | Skip | | Skills and the AI panel cover what plugins are mostly used for |
| Import .fig files | Build | 5 | Through Figma's REST export of a file the person owns |

## Accessibility (Draw's own, Figma has little of this)

| Feature | Draw | Note |
|---|---|---|
| Every gesture has a keyboard path, every change announced | Have | |
| Labels, descriptions and decorative marking per layer | Have | |
| Contrast and missing-label checks before export | Have | |
| Element tags (button, nav, heading) that carry into HTML | Have | |

## AI (Claude Design in Figma, inside Smith)

| Feature | Draw | Order | Note |
|---|---|---|---|
| Make a screen from a prompt | Have | | The AI panel starts (or continues) a chat with the Draw tools; each change lands in the open editor as one undo step |
| Edit the selection from a prompt ("make this denser", "dark mode") | Have | | The selection's outline goes with the ask |
| Variations of a frame, side by side | Have | | A quick ask in the panel |
| Rename layers sensibly | Have | | A quick ask in the panel |
| Fill with realistic content | Have | | A quick ask in the panel |
| Chat tools: read and edit a drawing from any Smith chat | Have | | draw_list, draw_get, draw_create, draw_add, draw_update, draw_remove, on specs (`packages/draw/src/ai/spec.ts`) |
| Describe a frame (for alt text and docs) | Build | 2 | |
| From a screenshot to editable layers | Build | 4 | Needs a model that reads images |
| Model choice | Part | 2 | The panel's chat uses the session's model like any other chat; a Draw default in Settings is still to do |

## Rounds

1. **The editor looks and works like Figma's UI3** (done 14 Dec): floating toolbar, Design, AI and Code tabs in the right panel (Prototype joins them in round 5), layout grids, Figma's zoom keys, and the AI panel with chat tools. I pulled shadows, blurs, layer blend modes and stroke align forward from round 2 while I was in the renderer.
2. **Properties to Figma's level**: constraints, clip switch, blend modes, angular and diamond gradients, image fills, stroke align, effects, min and max sizes, grid auto layout, the font picker, text case and decoration.
3. **Components and styles**: components, instances, overrides, styles, the assets panel, version history, polygons, stars, arrows, masks, rulers, measuring, outline mode, more exports.
4. **The rest of components and variables**: variants, properties, nested instances, variables and modes, comments, smart selection, find and replace.
5. **Prototyping and presenting**, the pencil, mixed text styles, and .fig import.
