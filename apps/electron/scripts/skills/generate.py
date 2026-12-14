"""Writes Smith's bundled skills: one small skill per job.

Run from anywhere: python3 apps/electron/scripts/skills/generate.py
It rewrites apps/electron/resources/skills/ (every <slug>/SKILL.md plus README.md)
from the table below, so edit the table, not the generated files.
"""
from pathlib import Path
import shutil, json
OUT = Path(__file__).resolve().parents[2] / 'resources' / 'skills'
if OUT.exists(): shutil.rmtree(OUT)

DESIGN_RULES = """Fit the project's own system: read its tokens, theme and two nearby screens first, and use a token before inventing a value. No generic AI looks (purple gradients, floating white cards, default Inter or Arial, emoji as decoration). Accessibility is part of the design, not a later pass: a change that would fail WCAG 2.2 AA isn't made, however good it looks. Report the 1 to 5 changes that matter most: what, where, why, the WCAG criterion it keeps or fixes when one applies, then the change (a diff or exact values)."""
A11Y_RULES = """Judge against WCAG 2.2 AA. Report each finding as one line, worst first: **[criterion]** where, what fails, who it stops (keyboard, screen reader, low vision, motion, cognitive), the fix (in code when the code is here). Prefer native HTML over ARIA. When something can't be judged from what's here, mark it **needs a real check** and say how: VoiceOver, keyboard only, 200% zoom, greyscale."""
WRITING_RULES = """Keep the meaning: change how it's said, never what's true; flag anything wrong in substance. Write for people who listen, skim or read in a second language too: words that make sense out of context, nothing that depends on color, shape or position, abbreviations spelled out the first time. Documentation is first person, casual and technical where it helps, and explains the how and the why; never "honest" or "honestly". Return the revised text, then at most three one-line notes on changes that aren't obvious."""
WEB_RULES = """Follow the project's own metadata pattern (a framework's metadata API, a head component or plain tags) and change nothing else. Report each finding as one line, worst first: where, what's wrong, the fix, with the WCAG criterion when it's an accessibility one. Never invent facts for structured data: no ratings, prices or reviews the page doesn't show."""

S = {}
def add(slug, name, desc, icon, intro, checks, rules, ref, access=()):
    S[slug] = (name, desc, icon, intro, checks, rules, ref, list(access))

# ── design ──────────────────────────────────────────────────────────────
def D(slug, name, desc, icon, intro, checks, access, ref): add(slug, name, desc, icon, intro, checks, DESIGN_RULES, ref, access)
D('design-critique', 'Design critique', 'Review a screen or component for hierarchy, clarity, consistency, craft, access and character, and name the one fix that matters most. Use for "what do you think of this design".', 'glyph:eye',
  'A review, not a rewrite.',
  ['Score 1 to 5, one sentence each: hierarchy (is the first thing seen the most important?), clarity (can a newcomer tell what to do?), consistency (does it belong with the rest?), craft (alignment, rhythm, edges), access (can someone on a keyboard, a screen reader or at 200% zoom do the same?), character (would anyone remember it?).', 'Name the single biggest problem and which skill fixes it (a design-* or an a11y-* one).'],
  ['Access is scored like the rest, never as a footnote: a 1 there caps the whole review.', 'Look for the quick tells: a missing focus ring, light grey text, meaning carried by color, icon buttons with no label.'],
  'Refactoring UI (Wathan and Schoger); WCAG 2.2 Quick Reference.')
D('design-polish', 'Design polish', 'Final pass before shipping a UI: alignment, spacing, radii, icon sizing, every interactive state, and the access details that go missing last.', 'glyph:spark',
  'The last pass before it ships.',
  ['Everything sits on one grid; nudge icons and round shapes optically.', 'Spacing comes from the scale only; radii and borders are consistent.', 'Hover, focus-visible, active, disabled and loading all exist and look related.', 'Icons are sized and stroked to match the text next to them.', 'Long names, zero items and a thousand items all still look right.'],
  ['The focus ring is designed, not the browser default left to chance: 2 px or more, 3:1 against its surroundings (2.4.7, 2.4.13).', 'Every target is at least 24 by 24 px (2.5.8); icon-only controls have a name.', 'Selected, error and disabled states differ by more than color (1.4.1).'],
  "Vercel's Web Interface Guidelines; Impeccable's polish command (impeccable.style).")
D('design-quieter', 'Design: quieter', 'Tone down a screen that is too loud: fewer colors, borders, shadows and accents, one clear focal point, without losing contrast or structure.', 'glyph:minus-circle',
  'For screens that shout.',
  ['In this order, stopping when it reads calmly: remove a color, remove a border or shadow, drop one font weight, merge competing accents into one.', 'Separate figure from ground with contrast and space, not decoration.', 'Keep exactly one focal point.'],
  ['Quieter never means fainter text: muted text still meets 4.5:1 (1.4.3).', 'A removed border or shadow can\'t take a control\'s edge with it: inputs and buttons keep a 3:1 boundary (1.4.11).', 'Headings that lose weight stay headings in the markup.'],
  "Impeccable's quieter command (impeccable.style).")
D('design-bolder', 'Design: bolder', 'Give a safe, generic screen one decisive move (type scale, one accent, asymmetric layout or a signature detail) that everyone can still use.', 'glyph:star',
  'For screens nobody would remember.',
  ['Make one move, not five: a type scale with real contrast, one committed accent, an asymmetric layout, or one distinctive detail that becomes the signature.', 'Say which move and why it fits the brand.'],
  ['Big display type still reflows at 320 px and 200% zoom (1.4.10); size it in rem with clamp, not vw alone.', 'Text on the new accent meets 4.5:1 in both themes.', 'An asymmetric layout keeps reading and focus order matching what\'s seen (1.3.2, 2.4.3); a moving signature has a reduced-motion version.'],
  "Impeccable's bolder command (impeccable.style).")
D('design-distill', 'Design: distill', 'Strip a screen down to what its task needs: remove, merge or move behind disclosure anything the user would not miss.', 'glyph:filter',
  'Less, until the task is obvious.',
  ['For each element ask: would the user miss it?', 'Remove it, merge it with a neighbour, or move it behind disclosure.', 'Report what was removed and where it went.'],
  ['Labels, headings and instructions that screen reader users rely on stay, visually hidden if they must (1.3.1, 3.3.2).', 'Anything behind disclosure is reachable by keyboard and announces its state (aria-expanded).', 'Fewer choices help everyone; never hide the way out (Cancel, Back, Undo).'],
  "Impeccable's distill command (impeccable.style).")
D('design-type', 'Design: typography', 'Check and fix typography: pairing, scale, measure, line height, figures and punctuation, readable for low vision and dyslexia.', 'glyph:text',
  'Type only.',
  ['A deliberate pairing with a reason; at most two families.', 'A modular scale (1.2 to 1.25 in UI, larger for editorial).', '45 to 75 characters per line; body line-height 1.4 to 1.6, headings tighter.', 'Tabular figures in tables; real quotes and dashes; text-wrap: balance on headings and pretty on body, so no one-word last lines.'],
  ['Body text at least 1rem, sizes in rem so zoom and the browser\'s text size work (1.4.4).', 'Left-aligned body, never justified; no long runs of capitals or italics.', 'Nothing clips when line-height is 1.5 and letter or word spacing is raised (1.4.12).'],
  'Practical Typography (Matthew Butterick); WCAG 2.2 Understanding 1.4.12.')
D('design-color', 'Design: color', 'Check and fix color: roles over hues, one accent, state colors with meaning, both themes, every pair at its contrast.', 'glyph:palette',
  'Color only.',
  ['Colors are roles (surface, text, muted, accent, positive, negative, focus), not hues.', 'One accent.', 'State colors keep their meaning and always come with an icon or word.', 'Both light and dark themes hold; adjust lightness in OKLCH so hues stay put.'],
  ['Each text role meets 4.5:1 (3:1 for large text) on every surface it sits on; borders, icons and focus 3:1 (1.4.3, 1.4.11).', 'Red and green never carry a difference alone (1.4.1).', 'Windows high contrast and forced-colors keep focus and borders visible (@media (forced-colors: active)).'],
  'Refactoring UI, the color chapter; WCAG 2.2 Understanding 1.4.11.')
D('design-space', 'Design: spacing', 'Check and fix spacing and rhythm: one scale, proximity, consistent sections, tokens over magic numbers, room to hit and to zoom.', 'glyph:columns',
  'Space only.',
  ['One spacing scale (a 4 or 8 base with half steps).', 'Related things sit closer than unrelated ones.', 'Section rhythm is consistent; outer margins generous, inner groups tight.', 'Tokens, never magic numbers.', 'Full-height layouts use dvh, not vh; fixed bars respect safe-area insets; z-index comes from one small scale.'],
  ['Small targets get spacing so a 24 px circle around each touches no other (2.5.8).', 'Works at 320 px wide without sideways scrolling (1.4.10); spacing in rem grows with text.', 'Visual order matches source order, so a screen reader hears the groups the eye sees (1.3.2).'],
  'Refactoring UI, the layout and spacing chapter.')
D('design-motion', 'Design: motion', 'Check and fix animation: purpose, duration, easing, transform-only, and a safe version for people who need less motion.', 'glyph:tempo',
  'Motion only.',
  ['Every animation explains something: where it came from, what changed, what is loading.', '120 to 250 ms for UI, up to 400 ms for large surfaces; ease-out in, ease-in out.', 'Animate transform and opacity only.'],
  ['prefers-reduced-motion gets a cross-fade or nothing; parallax, zoom and large slides always go (2.3.3).', 'Anything moving for over 5 seconds can be paused; nothing flashes more than three times a second (2.2.2, 2.3.1).', 'Animation never moves or hides the focused element.'],
  "Impeccable's animate command; Material motion guidance; WCAG 2.2 Understanding 2.3.3.")
D('design-motion-perf', 'Design: motion performance', 'Find and fix janky animation: layout thrashing, scroll handlers, big blurs, stray will-change. Use when motion stutters.', 'glyph:tempo',
  'Smooth, not just pretty.',
  ['Animate transform and opacity; paint or layout properties only on small, isolated elements.', 'Read layout once, then write: no reads and writes interleaved in a frame (FLIP for layout-like moves).', 'No animation driven by scroll events: scroll-driven timelines, or IntersectionObserver to start and pause.', 'Loops stop off screen; every requestAnimationFrame loop has a way to end.', 'will-change only during an animation; blur small and short; one animation system per component.'],
  ['The reduced-motion path is fast too: it removes the work, not just shortens it.', 'Jank on a slow Mac or with VoiceOver running is a bug, not a slow machine: test there.'],
  "ibelick's fixing-motion-performance skill (github.com/ibelick/skills, MIT).")
D('design-states', 'Design: states', 'List every state a component can be in and design the missing ones (loading, empty, error, overflow, zoom), heard as well as seen.', 'glyph:circle-progress',
  'Every state, accounted for.',
  ['List them: default, hover, focus-visible, active, selected, disabled, loading, empty, error, success, overflowing, right-to-left, 200% zoom, forced colors.', 'Mark each as designed or missing, and design the missing ones.'],
  ['Each state has a non-visual side: aria-pressed, aria-selected, aria-busy, aria-invalid, or a status message (4.1.2, 4.1.3).', 'Loading and success are announced without moving focus; errors are tied to their field.', 'A disabled control explains why somewhere, or stays enabled and explains on use.'],
  "Vercel's Web Interface Guidelines.")

# ── accessibility ───────────────────────────────────────────────────────
A = lambda *a: add(*a[:6], A11Y_RULES, a[6])
A('a11y-names', 'Accessible names', 'Check that buttons, links, fields, dialogs and images have accessible names and meaningful link text (WCAG 4.1.2, 1.1.1, 2.4.4, 2.5.3).', 'glyph:tag',
  'Can every control be named?', ['Every button, link, field and dialog has an accessible name; icon-only controls get aria-label or visually hidden text.', 'Images have alt, and alt="" when decorative; SVG icons next to text are aria-hidden.', 'Link text makes sense out of context: no "click here" or bare "more".', 'The visible label is part of the accessible name, at the start (2.5.3).', 'Roles and states are real: a div that acts as a button is a button (4.1.2).'], 'WCAG 2.2 Quick Reference; Inclusive Components (Heydon Pickering).')
A('a11y-contrast', 'Contrast', 'Check text and UI contrast in both themes and every state (WCAG 1.4.3, 1.4.11).', 'glyph:moon',
  'Is everything readable?', ['Text 4.5:1; large text (24 px, or 18.66 px bold) 3:1.', 'Component edges, focus rings and meaningful icons 3:1 against what is next to them.', 'Both themes, plus hover, selected and placeholder text people rely on.', 'Text over images or gradients measured at the worst spot.', 'forced-colors mode keeps focus and edges visible.'], 'WCAG 2.2 Understanding 1.4.3 and 1.4.11.')
A('a11y-keyboard', 'Keyboard', 'Check that everything works from the keyboard in a sensible order, with no traps, custom widgets follow their patterns, and hover content can be dismissed (WCAG 2.1.1, 2.1.2, 2.1.4, 2.4.3, 1.4.13).', 'glyph:keyboard',
  'Can it be used without a pointer?', ['Everything works with Tab, Shift-Tab, Return, Space, Escape, and arrows where the pattern expects them.', 'No keyboard traps; tab order follows reading order.', 'Custom widgets follow their APG pattern (roving tabindex for toolbars, tabs, trees, grids).', 'One-key shortcuts can be turned off or remapped (2.1.4).', 'Tooltips and hover cards open on focus too, stay while hovered, and Escape dismisses them (1.4.13).'], 'WAI-ARIA Authoring Practices Guide.')
A('a11y-focus', 'Focus', 'Check focus visibility and management: visible rings, nothing hidden under sticky bars, focus into and back from dialogs, never lost (WCAG 2.4.7, 2.4.11, 2.4.13, 3.2.1).', 'glyph:focus',
  'Can you always see where you are?', [':focus-visible always shows a clear ring, 2 px or more at 3:1.', 'The focused item is never hidden behind sticky headers or footers.', 'Opening a dialog moves focus in; closing returns it to the trigger.', 'Deleting or re-rendering never drops focus to the page body.', 'Focusing something never changes the page by itself (3.2.1).'], 'WCAG 2.2 Understanding 2.4.11.')
A('a11y-targets', 'Targets and pointers', 'Check target sizes, drag alternatives and pointer gestures (WCAG 2.5.8, 2.5.7, 2.5.1, 2.5.2).', 'glyph:target',
  'Can it be hit, by any pointer?', ['Pointer targets at least 24 by 24 CSS px, or spaced so a 24 px circle around each touches no other.', 'Aim for 44 px on touch.', 'Anything done by dragging also works with single clicks or taps (2.5.7).', 'Multi-finger or path gestures have a single-pointer way too (2.5.1).', 'Actions fire on release, so a slip can be cancelled by moving off (2.5.2).'], 'WCAG 2.2 Understanding 2.5.8.')
A('a11y-forms', 'Forms', 'Check labels, required fields, errors, autocomplete, time limits and sign-in (WCAG 1.3.1, 1.3.5, 3.3.1, 3.3.2, 3.3.7, 3.3.8, 2.2.1).', 'glyph:file-edit',
  'Can a form be completed by anyone?', ['Every field has a visible label tied to it in code, never a placeholder alone.', 'Required is marked in text, not color alone; personal fields have autocomplete tokens (1.3.5).', 'Errors name the field and the fix, sit next to it (aria-describedby) and are announced when they appear.', 'Nothing is asked twice in one flow; sign-in allows paste and password managers (3.3.7, 3.3.8).', 'Time limits can be turned off or extended (2.2.1).'], 'GOV.UK Design System form patterns.')
A('a11y-structure', 'Structure', 'Check headings, landmarks, lists, tables, skip links, page titles, language and consistent navigation and help (WCAG 1.3.1, 2.4.1, 2.4.2, 2.4.6, 3.1.1, 3.1.2, 3.2.3, 3.2.6).', 'glyph:outline',
  'Does the markup carry the shape?', ['One h1 and heading levels in order.', 'Landmarks (main, nav, header, footer), labelled when there are several of one kind.', 'Lists are lists; tables have headers.', 'A skip link where navigation repeats; a unique title per view; lang on the page and on passages in another language.', 'Navigation and the way to get help sit in the same place on every screen (3.2.3, 3.2.6).'], 'WCAG 2.2 Quick Reference.')
A('a11y-color', 'Not color alone', 'Check that no meaning depends on color alone: status, required, errors, links in text, chart series, selection (WCAG 1.4.1).', 'glyph:palette',
  'Would it make sense in greyscale?', ['Status, required fields, errors, chart series and selected states each also carry a word, icon, pattern or shape.', 'Links in body text are underlined, or differ by 3:1 and change on focus and hover.', 'Check it by viewing in greyscale and with a color-blindness filter.'], 'WCAG 2.2 Understanding 1.4.1.')
A('a11y-motion', 'Motion and flashing', 'Check reduced-motion support, pausable movement, flashing and autoplaying sound (WCAG 2.2.2, 2.3.1, 2.3.3, 1.4.2).', 'glyph:pause',
  'Is movement safe and stoppable?', ['prefers-reduced-motion is honoured.', 'Anything moving for over 5 seconds can be paused.', 'Nothing flashes more than three times a second.', 'Parallax and zooming transitions have a reduced alternative.', 'Sound that plays on its own for over 3 seconds can be stopped (1.4.2).'], 'WCAG 2.2 Understanding 2.3.3.')
A('a11y-dialogs', 'Dialogs', 'Check modal dialogs: role and label, focus trap, Escape, inert background, focus return.', 'glyph:window',
  'Does the dialog behave?', ['dialog element, or role=dialog with aria-modal, labelled by its heading.', 'Focus is trapped while open; Escape closes it.', 'The background is inert.', 'Focus returns to the trigger on close.', 'Destructive confirmations name the action on the button ("Delete 3 files"), never just OK.'], 'WAI-ARIA Authoring Practices: Dialog (Modal) pattern.')
A('a11y-reflow', 'Reflow and zoom', 'Check 320 px width, 200% zoom, raised text spacing and both orientations without loss or sideways scrolling (WCAG 1.4.10, 1.4.4, 1.4.12, 1.3.4).', 'glyph:zoom-in',
  'Does it survive zoom?', ['Works at 320 CSS px wide and 200% zoom with no horizontal scroll.', 'Line-height 1.5 and letter-spacing 0.12 em clip nothing.', 'The viewport never blocks pinch zoom (no maximum-scale=1 or user-scalable=no).', 'Works in portrait and landscape (1.3.4).'], 'WCAG 2.2 Understanding 1.4.10.')
A('a11y-announce', 'Status announcements', 'Check that status messages (saved, copied, results, errors) reach screen readers without moving focus (WCAG 4.1.3).', 'glyph:broadcast',
  'Do changes get announced?', ['Saved, copied, result counts and errors go through a live region, without stealing focus.', 'role=status for polite messages, role=alert only for urgent ones.', 'The live region exists before the message arrives; toasts stay long enough to read, or can be found again.'], 'WCAG 2.2 Understanding 4.1.3.')
A('a11y-media', 'Media', 'Check video and audio: captions, transcripts, audio description, controls and autoplay (WCAG 1.2.1, 1.2.2, 1.2.3, 1.2.5, 1.4.2).', 'glyph:play',
  'Can it be followed without sound, or without sight?', ['Videos with speech have accurate captions; audio-only has a transcript (1.2.1, 1.2.2).', 'What only the picture shows is described: audio description, or a text alternative (1.2.3, 1.2.5).', 'Players have keyboard-operable, named controls.', 'Nothing with sound autoplays; muted autoplay can be paused.'], 'W3C WAI: Making Audio and Video Media Accessible.')

# ── writing ─────────────────────────────────────────────────────────────
def W(slug, name, desc, icon, intro, checks, access, ref): add(slug, name, desc, icon, intro, checks, WRITING_RULES, ref, access)
W('writing-tighten', 'Writing: tighten', 'Cut filler and repetition from prose, aiming 20 to 30 percent shorter with nothing lost.', 'glyph:minus',
  'Shorter, same meaning.',
  ['Cut filler ("in order to", "basically", "it\'s important to note", "just", "really").', 'Cut openers that clear the throat and recaps that repeat the heading.', 'One word where three were; verbs over nouns made from verbs ("decide", not "make a decision").'],
  ['Shorter must not mean vaguer: keep the words that make a link, label or button make sense on its own (2.4.4).', 'Don\'t cut the instruction someone needs to fill in a field (3.3.2).'],
  "Zinsser's On Writing Well.")
W('writing-clarify', 'Writing: clarify', 'Make prose clearer: one idea per sentence, point first, concrete words, terms defined.', 'glyph:lamp',
  'Easier to follow.',
  ['One idea per sentence, subject near the start.', 'The point first, then the reason.', 'Replace vague words ("things", "various", "handle", "issues") with the actual thing.', 'Define a term the first time; prefer a concrete example to an abstract claim.'],
  ['No instructions that depend on sight: "the green button", "on the right", "below" (1.3.3); name the thing.', 'Steps in a numbered list, one action each.'],
  '18F plain language guide.')
W('writing-voice', 'Writing: my voice', "Bring text to my documentation voice: first person, plain verbs, explains how and why; strips hype and AI tells.", 'glyph:pen',
  'Sounds like me.',
  ['First person, plain verbs, technical where it helps, and always the how and the why.', 'Remove hype and stacked hedges.', 'Remove AI tells: "delve", "leverage", "robust", "seamless", "it\'s worth noting", "not only… but also", reflexive threes, closing summaries.'],
  ['Casual never means idioms or jokes a translator or screen reader user would trip on.', 'Key commands and settings spelled out as their names, not described by where they sit.'],
  'Mailchimp Content Style Guide, voice and tone.')
W('writing-plain', 'Writing: plain language', 'Rewrite for a general reader: common words, short sentences, active voice, no unexplained acronyms.', 'glyph:language',
  'Readable by anyone.',
  ['Common words and short sentences (about 15 to 20 words on average).', 'Active voice.', 'No unexplained acronyms; anything that needs context gets it.'],
  ['Aim for what a 13 to 14 year old reads easily; offer a summary when that can\'t hold (3.1.5).', 'Abbreviations expanded the first time, unusual words explained (3.1.3, 3.1.4).', 'Short paragraphs and front-loaded sentences help people with dyslexia and cognitive disabilities.'],
  'GOV.UK content design: writing for the web.')
W('writing-microcopy', 'Writing: interface copy', 'Write or fix UI text: buttons, labels, empty states, consistent terms, room for translation, names that match what assistive tech says.', 'glyph:select-text',
  'Words in the interface.',
  ['Buttons say what happens ("Save draft", not "OK"); sentence case.', 'Labels are nouns, actions are verbs; one term for one thing everywhere.', 'Empty states say what goes here and how to add the first one.', 'Leave room for translations 30 to 100 percent longer.'],
  ['The visible text is the accessible name, so voice control users can say what they see (2.5.3).', 'Labels never live only in placeholders or tooltips; the same action has the same name everywhere (3.2.4).'],
  'Microsoft Writing Style Guide, UI text.')
W('writing-errors', 'Writing: error messages', 'Write or fix error messages: what happened, why if it helps, and what to do next, without blame, findable by everyone.', 'glyph:warning',
  'Errors people can act on.',
  ['Each says what happened in the user\'s terms, why when it helps, and what to do next.', 'Name the field or thing that failed.', 'No blame, no bare codes, no "Oops".', 'Example: "Couldn\'t save the draft. The disk is full: free some space and try again."'],
  ['The message is text next to the field and tied to it, not color or an icon alone (3.3.1, 1.4.1).', 'It\'s announced when it appears, and doesn\'t vanish before it can be read (4.1.3).', 'A form with several errors gets a summary at the top that links to each one.'],
  'GOV.UK Design System: error messages.')
W('writing-alt', 'Writing: alt text', 'Write alt text that says what an image is for in its context; empty for decoration; the takeaway for charts.', 'glyph:image',
  'Images, in words.',
  ['Say what the image is for here, not every pixel; under about 125 characters; no "image of".', 'alt="" when it only decorates.', 'For a chart: the takeaway, and where the data is.'],
  ['Text in an image is in the alt text, word for word, or better, real text (1.4.5).', 'A linked image\'s alt says where the link goes; a complex image gets a longer description nearby.'],
  'W3C WAI images tutorial: alt decision tree.')
W('writing-headings', 'Writing: headings', 'Fix headings so skimming them gives the gist: telling, parallel, in order.', 'glyph:section',
  'Headings that tell.',
  ['Reading only the headings gives the gist.', 'Siblings are parallel in structure.', 'No clever headings that hide the topic.'],
  ['Screen reader users jump by headings: each one describes its section on its own (2.4.6).', 'Levels in order with one h1; a heading is marked as one, never only made bold (1.3.1).'],
  'GOV.UK content design: headings.')
W('writing-tells', 'Writing: model tells', 'Find what makes copy read as model-written (invented specifics, stat strips, contrast frames, virtue words) and replace each with a fact.', 'glyph:style-check',
  'Copy that reads as written for this, not generated.',
  ['Invented specifics: times, batch numbers, percentages nobody gave. Use real facts, or a plainer line.', 'A strip of three figures over one-word labels; each number belongs in the sentence it proves.', 'Contrast frames ("not X but Y", "rather than"), "X. Y." headings, negation runs: once at most.', 'Virtue words about ourselves (honest, quietly, genuinely, thoughtful); show it with a fact.', 'Even rhythm and a dry closer on every paragraph; text that talks about itself ("Below you will find"). A fix must not breed its twin.'],
  ['Stat strips and fragments read badly aloud: a screen reader hears "12. Rooms. 3. Ways." Full sentences fix both.', 'Emoji and arrows used as bullets are read out by name; use a real list.'],
  "taste-skill's copy-tells reference (github.com/Leonxlnx/taste-skill, MIT).")
W('writing-release-notes', 'Writing: release notes', "Write release notes from the reader's side: New, Changed, Fixed, each a bold lead and one or two sentences.", 'glyph:note',
  'What changed, for the person using it.',
  ['Group under New, Changed and Fixed.', 'Each item: a bold lead, then one or two sentences on what I can now do, written from my side of the screen.', 'No internal file names unless the reader is a developer.'],
  ['Accessibility changes get their own plain items ("VoiceOver now reads…", "Every control works from the keyboard"), not hidden in "fixes".', 'Shortcuts and settings are named, so they can be found by search and screen reader.'],
  "Smith's own notes in apps/electron/resources/smith-notes/.")

# ── web ─────────────────────────────────────────────────────────────────
add('web-metadata', 'Web: page metadata', 'Check and fix page titles, descriptions, canonical URLs, Open Graph and social cards, icons, lang and the viewport. Use before shipping a page.', 'glyph:globe',
  'What a page says about itself.',
  ['One title and description per page, from one place, no duplicates; titles short and in one format.', 'canonical, og:url and the real URL agree; noindex only for private, staging or duplicate pages.', 'Shareable pages: og:title, og:description and an og:image with an absolute URL; twitter:card summary_large_image.', 'A favicon, apple-touch-icon and theme-color; a manifest only if referenced; JSON-LD only for what the page renders.'],
  WEB_RULES, "ibelick's fixing-metadata skill (github.com/ibelick/skills, MIT).",
  ['Each title says what the page is, page first and site second; it\'s the first thing a screen reader announces (2.4.2).', 'html lang is set to the page\'s language (3.1.1); og:image has og:image:alt.', 'The viewport never blocks zoom: no maximum-scale=1 or user-scalable=no (1.4.4).'])

# ── shopping (docs/shopping/plan.md): skills that do a job rather than review one, written whole ──
RAW = {}
RAW['shopping-find'] = ('Shopping: find', "Find products across stores for something I want to buy and hand back a short list to compare as a picker. Use for 'find me…', 'I need…', 'which … should I buy'.", 'glyph:bag', """Search, compare, hand back a picker. Never buy anything.

## Find

- Ask one question first only when a missing budget, size or use would change the results.
- Search the web across stores, then read each product's own page; prefer the store's page over reviews and aggregators.
- Keep 3 to 8 products that fit: title, store, the store's product URL, the price as that page shows it, its currency, one line on why.
- A page that won't load or refuses automated reading is skipped and named, never reached another way.

## Hand back

- Build a picker with the shopping-picker skill, then reply with one line per product (title, store, price, why) and the picker's name.

## Accessibility

- Each line reads on its own when heard: price and currency in words a screen reader says right, no meaning in symbols or color.

## Never

- Add to a cart, check out, sign in to a store, or type payment, address or account details: buying is the person's.
- Invent a price, rating, review or stock level the page doesn't state.""")
RAW['shopping-picker'] = ('Shopping: picker', 'Build a picker: a Smith page made for one buying decision (compare table, side by side or ranked shortlist) that Shopping lists and can freeze into a price watch.', 'glyph:tag', """A page for one decision. Shopping lists it under Pickers and can freeze it into a price watch.

## Make it

- create_page, kind "live", named for the decision ("Rain boots under $150"); read pages.md for the bridge.
- write_page_data with set.shopping = { kind: "picker", question, products: [{ id, title, store, url, price, currency, note }] }: id in lower-case letters, digits and hyphens, at most 40 products. Shopping reads only this value, so the page shows exactly these.
- Render from the snapshot's kv.shopping, and show history from series price.<id> when it exists, so price checks show up.

## Layout

- Fit the decision: a compare table for specs, side by side for two or three, a ranked shortlist with reasons for more.
- Text only: no remote images, fonts or scripts. Prices with their currency, store names in words, each store URL as text (Shopping's board links to it).

## Accessibility

- A real table with th scope for comparisons, otherwise a heading per product.
- A price change shows an arrow and the amount, never color alone; 4.5:1 text, visible focus, 24 px targets.""")

for slug, (name, desc, icon, body) in RAW.items():
    d = OUT / slug
    d.mkdir(parents=True)
    (d / 'SKILL.md').write_text(f"""---
name: {json.dumps(name)}
description: {json.dumps(desc, ensure_ascii=False)}
icon: {json.dumps(icon)}
---

# {name}

{body}
""")

for slug, (name, desc, icon, intro, checks, rules, ref, access) in S.items():
    body = f"""---
name: {json.dumps(name)}
description: {json.dumps(desc, ensure_ascii=False)}
icon: {json.dumps(icon)}
---

# {name}

{intro} One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

""" + '\n'.join(f'- {c}' for c in checks) + (('\n\n## Accessibility\n\n' + '\n'.join(f'- {c}' for c in access)) if access else '') + f"""

## Report

{rules}

## Reference

{ref}
"""
    d = OUT / slug
    d.mkdir(parents=True)
    (d / 'SKILL.md').write_text(body)
groups = [('design-', 'Design'), ('a11y-', 'Accessibility'), ('writing-', 'Writing'), ('web-', 'Web')]
lines = ["# Bundled skills", "",
 "Generated by `apps/electron/scripts/skills/generate.py`; I edit the table there, not these files.", "",
 "These are Smith's own skills, one small job each, so I can call exactly the pass I want with `@` in a chat (`@a11y-focus`, `@writing-errors`) instead of one big skill that checks everything. They load straight from the app as the lowest-priority source: a skill with the same slug in `~/.agents/skills/`, the workspace or a project's `.agents/skills/` replaces one, which is how I'd change one for a single project. Each does one job, reports at most a handful of findings or the revised text, and leaves anything else it notices in a single \"Also noticed\" line.", ""]
for prefix, title in groups:
    lines += [f"## {title}", "", "| Skill | What it does |", "|---|---|"]
    for slug, v in S.items():
        if slug.startswith(prefix):
            lines.append(f"| `{slug}` | {v[1]} |")
    lines.append("")
lines += ["## Shopping", "", "| Skill | What it does |", "|---|---|"] + [f"| `{slug}` | {v[1]} |" for slug, v in RAW.items()] + [""]
lines += ["## Where the ideas come from", "",
 "ibelick's skills (github.com/ibelick/skills) for motion performance and page metadata, taste-skill (github.com/Leonxlnx/taste-skill) for the model tells in copy, Impeccable's command set (impeccable.style) for the design passes' shape, Refactoring UI and Practical Typography for the design rules, the WCAG 2.2 Quick Reference and the WAI-ARIA Authoring Practices for accessibility, and GOV.UK, 18F, Mailchimp and Microsoft's style guides plus Zinsser for the writing passes. Each skill names the one it leans on.", ""]
(OUT / 'README.md').write_text('\n'.join(lines))
print(len(S) + len(RAW), 'skills')
