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
| Layers panel, tree, rename, reorder by drag | Have | | Drag rows in front of, behind or into frames and groups; Escape cancels; Cmd-[ and Cmd-] from the keyboard |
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
| Constraints (left, right, left and right, centre, scale) | Have | | Followed on handle and W/H resizes, nested frames too; HTML gets right/bottom, stretch, calc() and % positions. A chat setting a width directly doesn't move children yet |
| Clip content | Have | | A switch on every frame |
| Layer opacity | Have | | |
| Blend modes (layer and fill) | Have | | Layer and per-fill blend, canvas, SVG and CSS (background-blend-mode for fills) |
| Multiple fills and strokes | Have | | |
| Solid, linear, radial fills | Have | | |
| Angular and diamond gradients | Have | | Angular is fine wedges (CSS conic-gradient on export); diamond is exact: four clipped linear gradients |
| Mesh gradient | Have | | Draw's own; Figma has none |
| Image fill (fill, fit, crop, tile) | Have | | Crop drags on the canvas; CSS can't fade an image fill, the export says so |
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
| Min and max width and height | Have | | Handle drags, auto layout fill and hug, CSS min/max |
| Stroke included in layout, canvas stacking order | Build | 4 | |
| Text baseline alignment | Build | 4 | |
| Grid auto layout (rows and columns, spans) | Have | | Fixed, fill and hug tracks, gaps, cells with spans, reading-order flow; exports as CSS grid |
| Layout grids on frames: columns, rows, square grid | Have | | Drawn over the frame, snapped to, Ctrl-G toggles them |

## Text

| Feature | Draw | Order | Note |
|---|---|---|---|
| Font family, weight, size, line height, letter spacing, alignment | Have | | |
| Font picker with the Mac's installed fonts and search | Have | | Local Font Access API on the device; each font shown in itself |
| Auto width, auto height, fixed | Have | | |
| Vertical alignment in a fixed box | Have | | Top, middle, bottom |
| Paragraph spacing, indentation | Build | 3 | |
| Case (upper, lower, title, small caps), decoration (underline, strike) | Have | | Display only: the text keeps what was typed; HTML uses text-transform |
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

## Styles

Figma's styles bundle a look you reuse: a paint, a whole text style, a stack of effects, a set of layout grids. Editing a style changes every layer that uses it, and a layer can detach to keep the values and drop the link.

| Feature | Draw | Order | Note |
|---|---|---|---|
| Color styles (any paint: solid, gradient, pattern, image) | Have | | Applied to fills and strokes; the section shows the style's name |
| Text styles (family, weight, size, line height, letter spacing, case, decoration) | Have | | |
| Effect styles (stacks of shadows and blurs) | Have | | Noise and texture too |
| Grid styles (layout grids) | Have | | |
| Edit a style, every user updates | Have | | One undo step for the style and all its layers; rename and delete in Assets |
| Detach a style | Have | | The layer keeps the look |
| Styles that use variables inside them | Build | 4 | Figma allows variables in styles, not the other way round |
| Styles in the chat tools | Have | | `draw_tokens` makes, updates and applies styles by name |

## Variables

Figma's variables are single values that can change by mode: a colour that's dark in dark mode, a spacing that's tighter in compact mode. Since Schema 2025 and Config 2026 they also cover motion timing and easing, can be extended per brand, and import and export as W3C design tokens.

| Feature | Draw | Order | Note |
|---|---|---|---|
| Types: color, number, string, boolean | Have | | Colours take alpha (#rrggbbaa) |
| Types: timing and easing (motion) | Build | 5 | With the motion timeline |
| Collections, groups by slash names, descriptions | Have | | Variables editor in Assets: a table with a column per mode |
| Modes per collection (light/dark, compact/comfy, brands) | Have | | No plan limits; a frame or page picks the mode for everything inside it, and layers moved in follow |
| Aliases (a variable pointing at another, across collections) | Have | | Each alias resolves in its own collection's mode; loops refused in the editor and on load |
| Scopes (which properties a variable is offered for) | Part | 3 | Honoured when binding; set from a chat or tokens import, an editor for them is next |
| Bind to fills, strokes, gradient stops, shadow colors | Part | 3 | Fills, strokes and shadow colours; gradient stops next |
| Bind to width, height, radius, padding, gap, stroke weight, opacity, blur | Have | | Padding and blur from a chat; the inspector has gap, sizes, radius, stroke weight and opacity |
| Bind to font family, weight, size, line height, letter spacing, text content | Have | | |
| Bind to layer visibility | Have | | |
| Find variables and styles in any colour field as you type | Part | 3 | The bind and style pickers search as you type; typing a name into the hex field itself is next |
| Code syntax per platform (web, iOS, Android) | Build | 4 | Shown in Dev Mode |
| Expressions (math, string joins, booleans) | Build | 4 | |
| Extended collections (a brand overrides a base system) | Build | 4 | Figma, November 2025 (Enterprise there; free here) |
| Import and export as W3C design tokens (DTCG JSON) | Have | | One file per mode, aliases kept, rem and px dimensions read |
| Export as CSS custom properties, with bound values as `var()` | Have | | `:root` defaults, a `[data-collection="mode"]` block per extra mode, mode attributes on frames |
| Check designs: find raw values that match a variable | Build | 4 | Figma's design-system linter (Schema 2025) |
| Set variable and conditionals in prototypes | Build | 5 | |
| Variables in the chat tools | Have | | `draw_tokens`, by name; `draw_get` lists them |

## Components

| Feature | Draw | Order | Note |
|---|---|---|---|
| Create component, instances | Build | 4 | |
| Overrides kept across updates, reset overrides | Build | 4 | |
| Detach instance, go to main component | Build | 4 | |
| Variants, component sets | Build | 4 | |
| Component properties (boolean, text, instance swap, variant) | Build | 4 | |
| Nested instances, instance swap | Build | 4 | |
| Slots (your own layers inside an instance, with rules for what fits) | Build | 4 | Figma, open beta March 2026 |
| Component motion (animate once, every instance moves) | Build | 5 | Figma, Config 2026 |
| Assets panel, local library | Build | 4 | Components, styles and variables in one place |
| Team libraries, publishing | Skip | | Drawings in a workspace share components instead |

## Motion, shaders and code (Config 2026)

| Feature | Draw | Order | Note |
|---|---|---|---|
| Motion timeline: keyframes, presets, easing | Build | 5 | |
| Springs, timing and easing variables | Build | 5 | Figma, November 2026 |
| Export MP4, WebM, animated SVG, GIF, Lottie | Build | 5 | Animated SVG and CSS first; video through ffmpeg if it's installed |
| Dev Mode for motion: copy as CSS, JSON or React | Build | 5 | |
| Shader fills and effects (parameterised, with on-canvas controls) | Build | 5 | A chat writes the shader; WebGL on the canvas, a still frame in exports |
| 3D transform effect with rotation handles | Build | 4 | Figma, November 2026; CSS `transform: perspective() rotate3d()` |
| Code layers (a live code component on the canvas) | Skip | | Workbench already turns frames into code, and a Page can hold live code |
| Generative plugins, Weave node workflows | Skip | | Smith's skills and chat tools cover this; no plugin runtime in Draw |
| Image tools: remove background, expand, erase, vectorize | Build | 5 | Vectorize first (bitmap to paths), the rest through a local image model |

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

## What Figma shipped, 2025 to 2026

I went through Figma's release notes, the Config 2026 recap, the Schema 2025 design-systems recap, the forum's monthly roundups and Figma Draw's coverage to make sure the tables above aren't a 2024 snapshot. The parts that changed the plan:

- **Config 2026 (June).** Figma Motion (a timeline with keyframes and presets, component motion, Dev Mode for motion, MP4, WebM, animated SVG and GIF export), shader fills and effects built by the agent, code layers, generative plugins, Weave node workflows on the canvas, and the Figma agent with skills, connectors and attachments.
- **Schema 2025 (design systems).** Extended collections, slots, Check designs (a linter that maps raw values to variables), Code Connect UI, native import and export of variables as W3C design tokens, and more modes (10 on Professional, 20 on Organization).
- **2026 monthly releases.** Easier variable and style binding from any colour field (February); slots in open beta, image editing, background removal, expand, erase and vectorize (March); Draw got auto layout, inline layer labels, text on a path and richer brush controls (May); timing and easing variable types with Motion (June); 3D transform, springs, Lottie export previews and agent-drawn editable illustrations (November); easing and timing variables in prototypes, and AI-assisted prototyping (December).

Sources: [Config 2026 recap](https://www.figma.com/blog/config-2026-recap/), [Introducing Figma Motion](https://www.figma.com/blog/introducing-figma-motion/), [Schema 2025 recap](https://www.figma.com/blog/schema-2025-design-systems-recap/), [February 2026 release notes](https://forum.figma.com/product-updates-3/what-we-covered-in-february-26-release-notes-51291), [Figma release notes via Releasebot](https://releasebot.io/updates/figma), [Introducing Figma Draw](https://www.figma.com/blog/introducing-figma-draw/), [Figma Draw in 2026](https://hundredtabs.com/blog/figma-draw-ai-illustration-2026), [Figma variables in 2026](https://www.pegasusdesignsystem.com/blog/figma-variables-guide), [March 2026 summary](https://note.com/thesaurus1/n/na4080f51e254?hl=en).

## Rounds

1. **The editor looks and works like Figma's UI3** (done 14 Dec): floating toolbar, Design, AI and Code tabs in the right panel (Prototype joins them in round 5), layout grids, Figma's zoom keys, and the AI panel with chat tools. I pulled shadows, blurs, layer blend modes and stroke align forward from round 2 while I was in the renderer.
2. **Properties to Figma's level** (done 14 Dec, but background blur on the canvas, describing a frame and a Draw model default): constraints, clip switch, blend modes, angular and diamond gradients, image fills, stroke align, effects, min and max sizes, grid auto layout, the font picker, text case and decoration.
3. **Styles and variables** (next): colour, text, effect and grid styles; variables with collections, modes, aliases and scopes, bound to every property Figma binds; design-token import and export; CSS custom properties in Dev Mode and HTML; the chat tools. Then version history, masks, rulers, outline mode, more exports.
4. **Components**: components, instances, overrides, variants, properties, slots, the assets panel; extended collections, expressions, Check designs; comments, smart selection, find and replace, text on a path, 3D transform.
5. **Motion and prototyping**: the motion timeline, timing and easing variables, springs, exports; prototyping with variables; shaders; vectorize and image tools; .fig import.
