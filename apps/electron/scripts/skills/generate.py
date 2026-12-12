"""Writes Smith's bundled skills: one small skill per job.

Run from anywhere: python3 apps/electron/scripts/skills/generate.py
It rewrites apps/electron/resources/skills/ (every <slug>/SKILL.md plus README.md)
from the table below, so edit the table, not the generated files.
"""
from pathlib import Path
import shutil, json
OUT = Path(__file__).resolve().parents[2] / 'resources' / 'skills'
if OUT.exists(): shutil.rmtree(OUT)

DESIGN_RULES = """Fit the project's own system: read its tokens, theme and two nearby screens first, and use a token before inventing a value. No generic AI looks (purple gradients, floating white cards, default Inter or Arial, emoji as decoration). Never trade contrast, focus visibility, target size or non-color meaning for looks. Report the 1 to 5 changes that matter most: what, where, why, then the change (a diff or exact values)."""
A11Y_RULES = """Judge against WCAG 2.2 AA. Report each finding as one line, worst first: **[criterion]** where, what fails, the fix (in code when the code is here). Prefer native HTML over ARIA. When something can't be judged from what's here, mark it **needs a real check** and say how to check it, rather than guessing."""
WRITING_RULES = """Keep the meaning: change how it's said, never what's true; flag anything wrong in substance. Documentation is first person, casual and technical where it helps, and explains the how and the why; never "honest" or "honestly". Return the revised text, then at most three one-line notes on changes that aren't obvious."""

S = {}
def add(slug, name, desc, icon, intro, checks, rules, ref):
    S[slug] = (name, desc, icon, intro, checks, rules, ref)

# ── design ──────────────────────────────────────────────────────────────
D = lambda *a: add(*a[:6], DESIGN_RULES, a[6])
D('design-critique', 'Design critique', 'Review a screen or component for hierarchy, clarity, consistency, craft and character, and name the one fix that matters most. Use for "what do you think of this design".', 'glyph:eye',
  'A review, not a rewrite.', ['Score 1 to 5, one sentence each: hierarchy (is the first thing seen the most important?), clarity (can a newcomer tell what to do?), consistency (does it belong with the rest?), craft (alignment, rhythm, edges), character (would anyone remember it?).', 'Name the single biggest problem and which design skill fixes it.'], 'Refactoring UI (Wathan and Schoger).')
D('design-polish', 'Design polish', 'Final pass before shipping a UI: alignment, spacing, radii, icon sizing and every interactive state. Use for "polish this" or before a release.', 'glyph:spark',
  'The last pass before it ships.', ['Everything sits on one grid; nudge icons and round shapes optically.', 'Spacing comes from the scale only; radii and borders are consistent.', 'Hover, focus-visible, active, disabled and loading all exist and look related.', 'Icons are sized and stroked to match the text next to them.', 'Long names, zero items and a thousand items all still look right.'], "Vercel's Web Interface Guidelines; Impeccable's polish command (impeccable.style).")
D('design-quieter', 'Design: quieter', 'Tone down a screen that is too loud: fewer colors, borders, shadows and accents, one clear focal point.', 'glyph:minus-circle',
  'For screens that shout.', ['In this order, stopping when it reads calmly: remove a color, remove a border or shadow, drop one font weight, merge competing accents into one.', 'Separate figure from ground with contrast and space, not decoration.', 'Keep exactly one focal point.'], "Impeccable's quieter command (impeccable.style).")
D('design-bolder', 'Design: bolder', 'Give a safe, generic screen one decisive move (type scale, one accent, asymmetric layout or a signature detail).', 'glyph:star',
  'For screens nobody would remember.', ['Make one move, not five: a type scale with real contrast, one committed accent, an asymmetric layout, or one distinctive detail that becomes the signature.', 'Say which move and why it fits the brand.'], "Impeccable's bolder command (impeccable.style).")
D('design-distill', 'Design: distill', 'Strip a screen down to what its task needs: remove, merge or move behind disclosure anything the user would not miss.', 'glyph:filter',
  'Less, until the task is obvious.', ['For each element ask: would the user miss it?', 'Remove it, merge it with a neighbour, or move it behind disclosure.', 'Report what was removed and where it went.'], "Impeccable's distill command (impeccable.style).")
D('design-type', 'Design: typography', 'Check and fix typography: pairing, scale, measure, line height, figures and punctuation.', 'glyph:text',
  'Type only.', ['A deliberate pairing with a reason; at most two families.', 'A modular scale (1.2 to 1.25 in UI, larger for editorial).', '45 to 75 characters per line; body line-height 1.4 to 1.6, headings tighter.', 'Tabular figures in tables; real quotes and dashes; text-wrap: balance on headings and pretty on body, so no one-word last lines.'], 'Practical Typography (Matthew Butterick).')
D('design-color', 'Design: color', 'Check and fix color: roles over hues, one accent, state colors with meaning, both themes.', 'glyph:palette',
  'Color only.', ['Colors are roles (surface, text, muted, accent, positive, negative, focus), not hues.', 'One accent.', 'State colors keep their meaning and always come with an icon or word.', 'Both light and dark themes hold; adjust lightness in OKLCH so hues stay put.'], 'Refactoring UI, the color chapter.')
D('design-space', 'Design: spacing', 'Check and fix spacing and rhythm: one scale, proximity, consistent sections, tokens over magic numbers.', 'glyph:columns',
  'Space only.', ['One spacing scale (a 4 or 8 base with half steps).', 'Related things sit closer than unrelated ones.', 'Section rhythm is consistent; outer margins generous, inner groups tight.', 'Tokens, never magic numbers.', 'Full-height layouts use dvh, not vh; fixed bars respect safe-area insets; z-index comes from one small scale.'], 'Refactoring UI, the layout and spacing chapter.')
D('design-motion', 'Design: motion', 'Check and fix animation: purpose, duration, easing, transform-only, and reduced motion.', 'glyph:tempo',
  'Motion only.', ['Every animation explains something: where it came from, what changed, what is loading.', '120 to 250 ms for UI, up to 400 ms for large surfaces; ease-out in, ease-in out.', 'Animate transform and opacity only.', 'prefers-reduced-motion gets a cross-fade or nothing; nothing loops at the edge of vision.'], "Impeccable's animate command; Material motion guidance.")
D('design-motion-perf', 'Design: motion performance', 'Find and fix janky animation: layout thrashing, scroll handlers, big blurs, stray will-change. Use when motion stutters.', 'glyph:tempo',
  'Smooth, not just pretty.', ['Animate transform and opacity; paint or layout properties only on small, isolated elements.', 'Read layout once, then write: no reads and writes interleaved in a frame (FLIP for layout-like moves).', 'No animation driven by scroll events: scroll-driven timelines, or IntersectionObserver to start and pause.', 'Loops stop off screen; every requestAnimationFrame loop has a way to end.', 'will-change only during an animation; blur small, short and never continuous.', 'Stay in the animation system already there; never mix two on one component.'], "ibelick's fixing-motion-performance skill (github.com/ibelick/skills, MIT).")
D('design-states', 'Design: states', 'List every state a component can be in and design the missing ones (loading, empty, error, overflow, zoom).', 'glyph:circle-progress',
  'Every state, accounted for.', ['List them: default, hover, focus-visible, active, selected, disabled, loading, empty, error, success, overflowing, right-to-left, 200% zoom.', 'Mark each as designed or missing, and design the missing ones.'], "Vercel's Web Interface Guidelines.")

# ── accessibility ───────────────────────────────────────────────────────
A = lambda *a: add(*a[:6], A11Y_RULES, a[6])
A('a11y-names', 'Accessible names', 'Check that buttons, links, fields, dialogs and images have accessible names and meaningful link text (WCAG 4.1.2, 1.1.1, 2.4.4, 2.5.3).', 'glyph:tag',
  'Can every control be named?', ['Every button, link, field and dialog has an accessible name; icon-only controls get aria-label or visually hidden text.', 'Images have alt, and alt="" when decorative.', 'Link text makes sense out of context: no "click here" or bare "more".', 'The visible label is part of the accessible name (2.5.3).'], 'WCAG 2.2 Quick Reference; Inclusive Components (Heydon Pickering).')
A('a11y-contrast', 'Contrast', 'Check text and UI contrast in both themes and every state (WCAG 1.4.3, 1.4.11).', 'glyph:moon',
  'Is everything readable?', ['Text 4.5:1; large text (24 px, or 18.66 px bold) 3:1.', 'Component edges, focus rings and meaningful icons 3:1 against what is next to them.', 'Both themes, plus hover and disabled states people rely on.', 'Text over images or gradients measured at the worst spot.'], 'WCAG 2.2 Understanding 1.4.3 and 1.4.11.')
A('a11y-keyboard', 'Keyboard', 'Check that everything works from the keyboard in a sensible order, with no traps, and custom widgets follow their patterns (WCAG 2.1.1, 2.1.2, 2.4.3).', 'glyph:keyboard',
  'Can it be used without a pointer?', ['Everything works with Tab, Shift-Tab, Return, Space, Escape, and arrows where the pattern expects them.', 'No keyboard traps; tab order follows reading order.', 'Custom widgets follow their APG pattern (roving tabindex for toolbars, tabs, trees, grids).'], 'WAI-ARIA Authoring Practices Guide.')
A('a11y-focus', 'Focus', 'Check focus visibility and management: visible rings, nothing hidden under sticky bars, focus into and back from dialogs, never lost (WCAG 2.4.7, 2.4.11, 2.4.13).', 'glyph:focus',
  'Can you always see where you are?', [':focus-visible always shows a clear ring.', 'The focused item is never hidden behind sticky headers or footers.', 'Opening a dialog moves focus in; closing returns it to the trigger.', 'Deleting or re-rendering never drops focus to the page body.'], 'WCAG 2.2 Understanding 2.4.11.')
A('a11y-targets', 'Target size', 'Check pointer and touch target sizes and drag alternatives (WCAG 2.5.8, 2.5.7).', 'glyph:target',
  'Can it be hit?', ['Pointer targets at least 24 by 24 CSS px, or spaced so a 24 px circle around each touches no other.', 'Aim for 44 px on touch.', 'Anything done by dragging also works with single clicks or taps.'], 'WCAG 2.2 Understanding 2.5.8.')
A('a11y-forms', 'Forms', 'Check form labels, required fields, errors and sign-in (WCAG 1.3.1, 3.3.1, 3.3.2, 3.3.7, 3.3.8).', 'glyph:file-edit',
  'Can a form be completed by anyone?', ['Every field has a visible label tied to it in code.', 'Required is marked in text, not color alone.', 'Errors name the field and the fix, and are announced when they appear.', 'Nothing is asked twice in one flow; sign-in allows paste and password managers.'], 'GOV.UK Design System form patterns.')
A('a11y-structure', 'Structure', 'Check headings, landmarks, lists, tables, skip links and page titles (WCAG 1.3.1, 2.4.1, 2.4.2, 2.4.6).', 'glyph:outline',
  'Does the markup carry the shape?', ['One h1 and heading levels in order.', 'Landmarks (main, nav, header, footer), labelled when there are several of one kind.', 'Lists are lists; tables have headers.', 'A skip link where navigation repeats; a unique title per view.'], 'WCAG 2.2 Quick Reference.')
A('a11y-color', 'Not color alone', 'Check that no meaning depends on color alone: status, required, errors, chart series, selection (WCAG 1.4.1).', 'glyph:palette',
  'Would it make sense in greyscale?', ['Status, required fields, errors, chart series and selected states each also carry a word, icon, pattern or shape.', 'Check it by viewing in greyscale.'], 'WCAG 2.2 Understanding 1.4.1.')
A('a11y-motion', 'Motion and flashing', 'Check reduced-motion support, pausable movement and flashing (WCAG 2.2.2, 2.3.1, 2.3.3).', 'glyph:pause',
  'Is movement safe and stoppable?', ['prefers-reduced-motion is honoured.', 'Anything moving for over 5 seconds can be paused.', 'Nothing flashes more than three times a second.', 'Parallax and zooming transitions have a reduced alternative.'], 'WCAG 2.2 Understanding 2.3.3.')
A('a11y-dialogs', 'Dialogs', 'Check modal dialogs: role and label, focus trap, Escape, inert background, focus return.', 'glyph:window',
  'Does the dialog behave?', ['dialog element, or role=dialog with aria-modal, labelled by its heading.', 'Focus is trapped while open; Escape closes it.', 'The background is inert.', 'Focus returns to the trigger on close.'], 'WAI-ARIA Authoring Practices: Dialog (Modal) pattern.')
A('a11y-reflow', 'Reflow and zoom', 'Check 320 px width, 200% zoom and raised text spacing without loss or sideways scrolling (WCAG 1.4.10, 1.4.4, 1.4.12).', 'glyph:zoom-in',
  'Does it survive zoom?', ['Works at 320 CSS px wide and 200% zoom with no horizontal scroll.', 'Line-height 1.5 and letter-spacing 0.12 em clip nothing.'], 'WCAG 2.2 Understanding 1.4.10.')
A('a11y-announce', 'Status announcements', 'Check that status messages (saved, copied, results, errors) reach screen readers without moving focus (WCAG 4.1.3).', 'glyph:broadcast',
  'Do changes get announced?', ['Saved, copied, result counts and errors go through a live region, without stealing focus.', 'role=status for polite messages, role=alert only for urgent ones.'], 'WCAG 2.2 Understanding 4.1.3.')

# ── writing ─────────────────────────────────────────────────────────────
W = lambda *a: add(*a[:6], WRITING_RULES, a[6])
W('writing-tighten', 'Writing: tighten', 'Cut filler and repetition from prose, aiming 20 to 30 percent shorter with nothing lost.', 'glyph:minus',
  'Shorter, same meaning.', ['Cut filler ("in order to", "basically", "it\'s important to note", "just", "really").', 'Cut openers that clear the throat and recaps that repeat the heading.', 'One word where three were; verbs over nouns made from verbs ("decide", not "make a decision").'], "Zinsser's On Writing Well.")
W('writing-clarify', 'Writing: clarify', 'Make prose clearer: one idea per sentence, point first, concrete words, terms defined.', 'glyph:lamp',
  'Easier to follow.', ['One idea per sentence, subject near the start.', 'The point first, then the reason.', 'Replace vague words ("things", "various", "handle", "issues") with the actual thing.', 'Define a term the first time; prefer a concrete example to an abstract claim.'], '18F plain language guide.')
W('writing-voice', 'Writing: my voice', "Bring text to my documentation voice: first person, plain verbs, explains how and why; strips hype and AI tells.", 'glyph:pen',
  'Sounds like me.', ['First person, plain verbs, technical where it helps, and always the how and the why.', 'Remove hype and stacked hedges.', 'Remove AI tells: "delve", "leverage", "robust", "seamless", "it\'s worth noting", "not only… but also", reflexive threes, closing summaries.'], 'Mailchimp Content Style Guide, voice and tone.')
W('writing-plain', 'Writing: plain language', 'Rewrite for a general reader: common words, short sentences, active voice, no unexplained acronyms.', 'glyph:language',
  'Readable by anyone.', ['Common words and short sentences (about 15 to 20 words on average).', 'Active voice.', 'No unexplained acronyms; anything that needs context gets it.'], 'GOV.UK content design: writing for the web.')
W('writing-microcopy', 'Writing: interface copy', 'Write or fix UI text: buttons, labels, empty states, consistent terms, room for translation.', 'glyph:select-text',
  'Words in the interface.', ['Buttons say what happens ("Save draft", not "OK"); sentence case.', 'Labels are nouns, actions are verbs; one term for one thing everywhere.', 'Empty states say what goes here and how to add the first one.', 'Leave room for translations 30 to 100 percent longer.'], 'Microsoft Writing Style Guide, UI text.')
W('writing-errors', 'Writing: error messages', 'Write or fix error messages: what happened, why if it helps, and what to do next, without blame.', 'glyph:warning',
  'Errors people can act on.', ['Each says what happened in the user\'s terms, why when it helps, and what to do next.', 'Name the field or thing that failed.', 'No blame, no bare codes, no "Oops".', 'Example: "Couldn\'t save the draft. The disk is full: free some space and try again."'], 'GOV.UK Design System: error messages.')
W('writing-alt', 'Writing: alt text', 'Write alt text that says what an image is for in its context; empty for decoration; the takeaway for charts.', 'glyph:image',
  'Images, in words.', ['Say what the image is for here, not every pixel; under about 125 characters; no "image of".', 'alt="" when it only decorates.', 'For a chart: the takeaway, and where the data is.'], 'W3C WAI images tutorial: alt decision tree.')
W('writing-headings', 'Writing: headings', 'Fix headings so skimming them gives the gist: telling, parallel, in order.', 'glyph:section',
  'Headings that tell.', ['Reading only the headings gives the gist.', 'Siblings are parallel in structure.', 'No clever headings that hide the topic; levels in order.'], 'GOV.UK content design: headings.')
W('writing-tells', 'Writing: model tells', 'Find what makes copy read as model-written (invented specifics, stat strips, contrast frames, virtue words) and replace each with a fact.', 'glyph:style-check',
  'Copy that reads as written for this, not generated.', ['Invented specifics: times, batch numbers, percentages nobody gave. Use real facts, or a plainer line.', 'A strip of three figures over one-word labels; each number belongs in the sentence it proves.', 'Contrast frames ("not X but Y", "rather than", "without the"), "X. Y." headings, negation runs: once at most.', 'Virtue words about ourselves (honest, quietly, genuinely, thoughtful); show it with a fact.', 'Even rhythm: every card the same length, a dry closer on every paragraph. Spend words where the facts are.', 'Text that talks about itself ("Below you will find"). Fixing one tell must not breed its twin: no hype becomes no calm words either.'], "taste-skill's copy-tells reference (github.com/Leonxlnx/taste-skill, MIT).")
W('writing-release-notes', 'Writing: release notes', "Write release notes from the reader's side: New, Changed, Fixed, each a bold lead and one or two sentences.", 'glyph:note',
  'What changed, for the person using it.', ['Group under New, Changed and Fixed.', 'Each item: a bold lead, then one or two sentences on what I can now do, written from my side of the screen.', 'No internal file names unless the reader is a developer.'], "Smith's own notes in apps/electron/resources/smith-notes/.")

# ─── web ────────────────────────────────────────────────────────────────
WEB_RULES = """Follow the project's own metadata pattern (a framework's metadata API, a head component or plain tags) and change nothing else. Report each finding as one line, worst first: where, what's wrong, the fix. Never invent facts for structured data: no ratings, prices or reviews the page doesn't show."""
add('web-metadata', 'Web: page metadata', 'Check and fix page titles, descriptions, canonical URLs, Open Graph and social cards, icons and lang. Use before shipping a page.', 'glyph:globe',
  'What a page says about itself.', ['One title and description per page, from one place, no duplicates; titles short and in one format.', 'canonical, og:url and the real URL agree; noindex only for private, staging or duplicate pages.', 'Shareable pages: og:title, og:description and an og:image with an absolute URL; twitter:card summary_large_image.', 'A favicon, apple-touch-icon and theme-color; a manifest only if referenced.', 'html lang set; hreflang only for pages that exist; JSON-LD only for what the page renders.'], WEB_RULES, "ibelick's fixing-metadata skill (github.com/ibelick/skills, MIT).")

for slug, (name, desc, icon, intro, checks, rules, ref) in S.items():
    body = f"""---
name: {json.dumps(name)}
description: {json.dumps(desc, ensure_ascii=False)}
icon: {json.dumps(icon)}
---

# {name}

{intro} One job only: anything else noticed goes in one closing line under "Also noticed", unfixed.

## Check

""" + '\n'.join(f'- {c}' for c in checks) + f"""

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
lines += ["## Where the ideas come from", "",
 "ibelick's skills (github.com/ibelick/skills) for motion performance and page metadata, taste-skill (github.com/Leonxlnx/taste-skill) for the model tells in copy, Impeccable's command set (impeccable.style) for the design passes' shape, Refactoring UI and Practical Typography for the design rules, the WCAG 2.2 Quick Reference and the WAI-ARIA Authoring Practices for accessibility, and GOV.UK, 18F, Mailchimp and Microsoft's style guides plus Zinsser for the writing passes. Each skill names the one it leans on.", ""]
(OUT / 'README.md').write_text('\n'.join(lines))
print(len(S), 'skills')
