# Plan: Draw

Draw is Smith's freeform design view: a sidebar item that opens an infinite canvas where I place frames, shapes, text, images and vector paths wherever I want, the way I would in Figma. It's built from scratch inside Smith, runs entirely on this Mac, and works without a code project.

It's a sibling of Workbench, not a part of it. Workbench edits a project's real code; Draw is where an idea starts before there's any code. A frame I draw can go to Workbench later as a starting point, but nothing in Draw depends on a project, a dev server or a model.

## Progress

- **Step 1, the core (14 Dec).** `packages/draw` holds the document model and `parseDrawing`, edits with inverses and the undo history, transforms, hit testing (exact on paths), marquee selection, snapping with guides, move, align, distribute, resize and rotate with handles, reparenting that keeps a layer in place, group and ungroup, layer order, duplicate, copy and paste, path geometry, boolean operations, SVG export with its accessibility markup, and the 1.1.1 and 1.4.3 checks. 98 tests.
- **Steps 2 to 4, the view, images and export, and the pen (14 Dec).** The Draw sidebar view (a feature module, on by default), storage in `packages/shared/src/drawings` and the `draw:*` channels, the drawings list, and the editor: toolbar, pages, layers tree, canvas, inspector, autosave with conflict detection, image import, SVG and PNG export, the pen and point editing, and the boolean operations. The playground has it with an in-memory store (`playground/registry/draw.tsx`), and I drove the main gestures there with Playwright: drag, draw, keyboard creation and nudges, union, the pen, undo and redo, editing text in place, typed sizes, the checks, SVG and PNG export and image import.
- **Glyphs (14 Dec).** Added to Smith's table first; `docs/draw/glyphs.md` has each drawing for porting to `thoughtgrain/glyphs`.
- **Auto layout and HTML and CSS export (14 Dec).** Frames can lay out their children in a row or column (gap, padding, alignment, wrap), and each child hugs, fills or stays fixed (`layout/autolayout.ts`, reflowed after every edit). `exportHtml` turns a frame into HTML and CSS: flexbox where there's auto layout, absolute positions elsewhere, rem text sizes, alt text, and the element a frame or text says it is.
- **Gradients (14 Dec).** Linear, radial and mesh fills, edited by labelled fields and by handles on the canvas. A mesh is tessellated into blended quads in the core (`geometry/mesh.ts`), so the canvas, SVG and PNG all draw the same thing; CSS gets an exact linear or radial gradient and an approximation of a mesh.
- **Vector networks (14 Dec).** Paths are vertices, edges and regions instead of chains of points (`geometry/network.ts`, below). The pen joins and branches, point editing adds, joins, heals and fills areas, and files from before load as networks.
- **Figma round 1, UI3 and Claude in the editor (14 Dec).** The editor now has Figma's UI3 shape: tools float at the foot of the canvas, the header carries the view controls, and the right panel has Design, AI and Code tabs. The AI tab sends an ask (with the selection's outline) to a chat that has six Draw tools, and every change the chat makes reaches the open editor as a `DrawingChange` that lands as one undo step, so I can watch Claude work and undo any of it. Specs (`ai/spec.ts`) are how both the tools and the panel describe layers. The Code tab shows the selected layer's HTML and CSS. From round 2 I pulled in drop and inner shadows, layer and background blur, layer blend modes, inside and outside strokes, and layout grids that draw over frames and snap; one module (`export/effects.ts`) writes the SVG filter and the CSS, so the canvas and both exports agree. `docs/draw/figma-parity.md` tracks the rest line by line.
- **Vector tools and Dev Mode (14 Dec).** The toolbar groups its tools the way Figma does, with menus: move and hand; frame; rectangle, line, arrow, ellipse, polygon, star and image; pen and pencil; text. The arrow, polygon, star and pencil are new (`geometry/shapes.ts`): each makes an ordinary vector network, so point editing works on all of them, and the pencil simplifies a stroke with Ramer–Douglas–Peucker before smoothing it. Dev Mode (Shift-D, or the switch at the end of the toolbar) makes the canvas read-only, draws redlines (`geometry/measure.ts`) from the selection to whatever the pointer is over, and swaps the Design tab for Inspect: the box model, layout, type, colours as copyable values, the layer's own CSS (`layerCss`), and the full HTML and CSS. Option shows the same redlines in Design Mode, and a size badge sits under the selection.
- **Illustration, Figma Draw's set (14 Dec).** A brush tool (B) with a bar of brushes to pick before drawing; stretch brushes (ribbons whose width follows a profile) and scatter brushes (stamped shapes), plus a dynamic wobble, all from `geometry/brush.ts`, seeded from the layer's id so the canvas and both exports draw the same strokes. Pattern fills (`geometry/pattern.ts`: eight tiles, colour, background, size, angle) and two new effects, noise and texture, as SVG filters (and a grain layer in CSS). A chat can illustrate too: `draw_add` takes SVG path data (`geometry/svg-path.ts`), brushes, patterns, noise and texture.
- **Styles and variables (14 Dec).** Figma's model in `packages/draw/src/tokens`: collections of colour, number, string and boolean variables with modes and aliases, and paint, text, effect and grid styles. A bound or styled layer keeps the resolved value in its own properties, and every change to a variable, style or mode rewrites the users in the same batch, so the canvas, layout and exports never see a token and undo is one step. Frames and pages pick modes; layers moved into a frame take its modes. Variables export as CSS custom properties (bound properties as `var()`) and as W3C design tokens. The editor has bind buttons, style pickers, a mode picker, an Assets tab and a variables table; chats get `draw_tokens`.
- **Figma round 2, properties (14 Dec).** Text case (upper, lower, title, small caps) and decoration as display settings, so what was typed stays put and HTML uses `text-transform` (`model/text.ts`), plus vertical alignment in fixed boxes. Constraints and min/max sizes (`geometry/constraints.ts`): a frame's freely placed children follow it on resize, and the HTML export turns the same constraints into right, stretch, `calc()` and percentage positions, so an exported page responds the way the frame does. Angular and diamond gradients, image fills (fill, fit, crop, tile) and a blend mode per fill (`geometry/gradients.ts`); the canvas draws the new kinds from the exporter's own markup so the two can't drift. A font picker over the Mac's installed fonts, read on the device. Drag to reorder and reparent in the layers tree (`moveLayers`). Grid auto layout (`layout/grid.ts`), solved like CSS grid and exported as it. 259 tests.
- **Still to do:** step 5 (a frame into Workbench), the rest of the parity rounds, and a first run in the real app on the Mac.

## Why build it instead of adopting something

I looked at Penpot (self-hosted, and I don't want to run it), OpenPencil (MIT and local, but its own README says it isn't ready for real use) and Graphite (procedural illustration, not interface work). None fits the way Smith works: local first, no phone-homes, Lookout glyphs, accessible to drive with a keyboard and VoiceOver, and the same agent and models as the rest of the app. Owning it means those rules hold everywhere instead of being bolted on.

## Decisions already made

- **Its own sidebar view, Draw**, with the `pen` glyph. Not a tab in Workbench, because drawing shouldn't need a project folder.
- **A drawing document, with SVG and PNG as exports.** The document is JSON and holds everything the canvas needs (pages, frames, layer names, accessibility labels, swatches). SVG is what leaves Draw, never the other way round, so I never lose data to an SVG round trip.
- **Interface sketching first.** Frames, rectangles, ellipses, text and images placed freely, with snapping, alignment and a real layers tree. The pen tool and point editing come next, then boolean operations.
- **My own code for everything except hard geometry.** Boolean operations come from `polygon-clipping` (MIT), which clips polygons: curves are flattened finely first, so a boolean's result is straight segments that look the same at any normal zoom. The document model, edits, undo, hit testing, snapping, rendering and export are mine.
- **Local only.** No account, no network calls, no fonts fetched from the web. Fonts are the ones installed on this Mac.
- **The name avoids "board".** Smith already has a task board, so this is Draw, and its files are drawings.

## Architecture

### Where the code lives

| Path | What it holds |
|---|---|
| `packages/draw/` | The core, with no DOM and no Node: document model, validation, edits and undo, geometry, snapping, export, accessibility checks. Runs in the renderer, the server and tests alike |
| `packages/draw/src/model/` | Types, `createDrawing`, `parseDrawing` (strict validation with size limits), tree helpers |
| `packages/draw/src/ops/` | Edit operations, `applyOps` with inverses, and the undo history |
| `packages/draw/src/geometry/` | Matrices, world transforms, bounds, hit testing, marquee selection, snapping, align and distribute |
| `packages/draw/src/export/` | SVG export, with accessibility markup |
| `packages/draw/src/a11y/` | Checks on a drawing: unlabelled frames and images (1.1.1), text contrast against what's behind it (1.4.3) |
| `packages/shared/src/drawings/` | Storage: workspace-scoped `drawings/{slug}/drawing.json` plus `assets/` for images, the same contract as Pages |
| `packages/server-core/src/handlers/rpc/draw.ts` | `draw:*` RPC channels: list, get, create, save, rename, delete, import an image, export |
| `apps/electron/src/renderer/components/draw/` | The view: drawing list, canvas, toolbar, layers, inspector |

### The document

One drawing is one JSON file:

- **Pages**, each with its own canvas and background.
- **Nodes** in one flat map keyed by id, each with a `parent` (a page or a container) and, for containers, an ordered `children` list. Flat with parent pointers makes edits, undo and lookups cheap; the order lives in exactly one place.
- **Node types:** `frame` (a screen or artboard; clips its content when asked), `group`, `rect`, `ellipse`, `path`, `text`, `image`.
- **Every node** has a position relative to its parent, a size, a rotation about its centre, opacity, visibility, a lock, fills and strokes, and an `a11y` block: a label, a description, or marked decorative.
- **Paths** are vector networks, the way Figma does them: `vertices` (points in the node's own coordinates), `edges` between two vertices with an optional handle at each end, and `regions`, each a list of closed loops of edges that get the fill. Handles live on the edge, not the vertex, so three or more edges can meet at a point and each keep its own curve. Strokes draw every edge, chained through the points where exactly two meet so joins stay joined; fills draw the regions by the layer's fill rule. Both still come out as plain SVG path data, so export is exact.

  I went with this over chains of points (what the first version stored) because chains can't branch: a T or a shape split down the middle took two layers. The cost is finding closed areas, which a chain gets for free. `faces()` walks the network as a planar graph: at each vertex it sorts the edges leaving by angle, and arriving along one edge it leaves by the edge just before the way back. That traces every enclosed area once with positive area, and each connected piece's outside with negative area; an outside that sits inside another piece's area becomes a hole in it. Like Figma, two edges that cross without a vertex there aren't a junction.

  Fills follow edits. Splitting an edge splits it in every loop that used it, deleting a point between two edges heals them into one, and anything that opens a loop drops that region. When a new edge cuts across filled area, I rebuild the regions as one per face, filled wherever the old ones covered (sampling a point well inside each face), so both halves stay filled and either can be emptied on its own. A path with no regions yet fills whatever its first closing edge encloses, which keeps the pen's old "close it and it fills" behaviour. Files that stored `subpaths` convert on load: each point a vertex, each pair an edge, each closed chain a loop of one region.
- **Text** has its font, size, weight, line height, letter spacing, alignment and sizing (auto width, auto height or fixed).
- **Images** point at a file in the drawing's `assets/` folder, never at a URL.

`format: "smith-drawing"` and `version: 1` sit at the top, so a later version can migrate older files. `parseDrawing` refuses anything it doesn't understand rather than guessing: unknown node types, broken parent links, cycles, colours that aren't hex, numbers that aren't finite, and files past the limits.

### Edits and undo

Every change is an operation: create (a node and everything inside it), delete, set properties, move (reparent or reorder), and the same for pages. `applyOps` returns the new document and the inverse operations, so undo is applying the inverse. The document is immutable, so the canvas can compare old and new by reference and redraw only what changed.

The history merges a run of the same gesture (one drag, one field being typed into) into one undo step, so Undo after a drag puts the shape back where the drag started, not one pixel back.

### The canvas

The canvas is SVG in the renderer, not iframes. A drawing is data, not code, so it doesn't need the sandbox Workbench needs, and SVG gives me exact vector rendering, hit areas and text for free. The overlay (selection, handles, guides, the marquee) is a second SVG layer in screen space, so handles stay the same size at every zoom.

If a drawing grows past what SVG redraws smoothly, I'll move the content layer to a canvas element and keep the overlay as SVG. The canvas bench Workbench already has is how I'll measure that.

### Tools

- **Select** (V): click, Shift-click, marquee, drag to move, handles to resize and rotate. Arrow keys nudge by 1, Shift with arrows by 10.
- **Frame** (F), **Rectangle** (R), **Ellipse** (O), **Text** (T), **Image** (insert from a file).
- **Pen** (P): click for corners, drag for curves (Option for a corner with a handle), click any point or line of the path to join it. With a point picked while editing points, P draws out from it.
- **Point editing** (double-click a path, or Return): drag points, handles or whole lines; `[` and `]` pick points (Shift adds), arrows nudge, C switches smooth and corner, J joins two points, Delete removes (healing a point between two lines), double-click a line to add a point, B to fill areas by clicking or with `[`, `]` and Return.
- **Hand** (H, or Space held) and zoom (plus, minus, 0 for fit, 1 for 100%).
- Snapping to the edges and centres of nearby layers and to the pixel grid, with guides drawn while it snaps.
- Align and distribute, group and ungroup, bring forward and send back, duplicate, copy and paste.

### Accessibility

Drawing tools are where design apps usually fail keyboard and screen-reader users, so this is part of every step, not a pass at the end.

- **Every gesture has a keyboard path.** A shape tool plus Return makes the shape at the centre of the view at a default size; arrows move it, Option with arrows resizes it, and the inspector has a number field for every value. The pen tool gets a point cursor moved with arrows, with Return to place a point.
- **The layers tree is the accessible copy of the canvas.** It follows the ARIA tree pattern with roving focus, and focus follows selection both ways. The canvas content itself is hidden from assistive tech, since the tree describes the same layers in words.
- **Every selection and change is announced** through a live region: "Rectangle 2, 120 by 80, at 40, 60".
- **Tab always leaves the canvas** (2.1.2). Shortcuts are single keys only while the canvas has focus, so they never fire while typing elsewhere (2.1.4).
- **Exports carry accessibility.** An exported frame is an SVG with `role="img"`, a `<title>` and a `<desc>` from its label and description, or `aria-hidden="true"` when it's marked decorative.
- **The drawing is checked** before export: frames and images without a label, and text that fails 4.5:1 (3:1 when large) against the solid fill behind it.
- Draw's own interface follows Smith's rules: WCAG 2.2 AA, 24 by 24 targets, never colour alone, Lookout glyphs only.

## Steps

1. **The core package** (`packages/draw`): model, validation, edits and undo, geometry, snapping, align, SVG export and the accessibility checks, all with tests. No UI.
2. **The view:** the sidebar item, drawing list, storage and RPC, the canvas rendering a drawing, pan and zoom, selection, move, resize and rotate, the shape and text tools, layers, the inspector, autosave, and the keyboard model.
3. **Images and export:** import images into `assets/`, export a frame or selection as SVG or PNG, copy as SVG.
4. **The pen tool:** draw and edit paths, point types, then boolean operations and outline stroke from the chosen library.
5. **Into code:** send a frame to Workbench as a starting point for a component, written by the agent model.
6. **The agent:** session tools to read and edit a drawing, so a local model can make variations of a frame.

## Glyphs to add

In `thoughtgrain/glyphs` (`lookout_icons.py`), then `scripts/sync-glyphs.sh`: `frame`, `square`, `line`, `align-left`, `align-center-h`, `align-right`, `align-top`, `align-center-v`, `align-bottom`, `distribute-h`, `distribute-v`, `bring-forward`, `send-backward`, and in step 4 `union`, `subtract`, `intersect`, `exclude`. `pen`, `pointer`, `hand`, `text`, `image`, `circle`, `layers`, `grid`, `group`, `duplicate`, `lock`, `eye` and the zoom glyphs already exist.

## Risks

- **Text measurement.** Wrapping text needs real font metrics. In the renderer I measure with the DOM; the core only breaks lines on new lines. SVG export writes each measured line as its own `<tspan>`, so an export looks the same without Smith.
- **Performance past a few thousand layers.** The fallback is the canvas-element content layer described above.
- **Fonts.** A drawing names fonts by family. On another Mac without that font it falls back, and the inspector shows a missing-font warning rather than silently swapping.
