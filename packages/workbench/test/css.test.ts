import { describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { applyEdits } from '../src/edits'
import { parseJsx } from '../src/adapters/react-jsx/parse'
import { patchJsx } from '../src/adapters/react-jsx/patch'
import { renderNode } from '../src/render/html'
import { parseCss, simpleClassRules, simpleClassSelector } from '../src/styling/css/parse'
import { planDeclaration, planNewRule } from '../src/styling/css/edit'
import { classifyToken, readTokens } from '../src/styling/css/tokens'
import { CssProject, suggestClassName } from '../src/styling/css/project'
import { planCssWrite } from '../src/styling/css/write'
import { buildCanvasCss, canvasModuleClass, scopeSelector } from '../src/styling/css/canvas-css'
import { buildCssControls, changeCssControl, cssValue } from '../src/styling/css/controls'
import { findGlobalStylesheets } from '../src/project/stylesheets'
import { scanProject } from '../src/project/scan'
import { stylingFromScan } from '../src/styling'
import { openDocument, writeEdits } from '../src/project/document'

function project(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'wb-css-'))
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true })
    writeFileSync(path.join(root, rel), text)
  }
  return root
}

const edit = (css: string, selector: string, prop: string, value: string | null) => {
  const sheet = parseCss(css)
  const rule = sheet.blocks.find(b => b.prelude === selector)!
  return applyEdits(css, planDeclaration(sheet, rule, prop, value))
}

describe('reading CSS', () => {
  test('finds rules, at-rules and declarations, past comments and strings', () => {
    const css = `/* { not a block } */\n.card { padding: 1rem; content: "a } b;"; }\n@media (min-width: 40rem) {\n  .card { padding: 2rem }\n}\n`
    const sheet = parseCss(css)
    expect(sheet.blocks.map(b => [b.kind, b.prelude, b.context.length])).toEqual([
      ['rule', '.card', 0], ['at-rule', '@media (min-width: 40rem)', 0], ['rule', '.card', 1],
    ])
    expect(sheet.blocks[0]!.declarations.map(d => [d.property, d.value])).toEqual([['padding', '1rem'], ['content', '"a } b;"']])
    // Only the top-level .card is the class's own rule
    expect(simpleClassRules(sheet).get('card')).toBe(sheet.blocks[0])
  })

  test('a simple class selector is one class and nothing more', () => {
    expect(simpleClassSelector('.card')).toBe('card')
    for (const s of ['.card a', '.card:hover', 'a.card', '.card, .tile', '#card']) expect(simpleClassSelector(s)).toBeNull()
  })

  test('keeps !important out of the value', () => {
    const d = parseCss('.a { color: red !important; }').blocks[0]!.declarations[0]!
    expect([d.value, d.important]).toEqual(['red', true])
  })
})

describe('editing a declaration', () => {
  test('changes only the value', () => {
    expect(edit('.card {\n  padding: 1rem;\n  color: red;\n}\n', '.card', 'padding', 'var(--space-4)'))
      .toBe('.card {\n  padding: var(--space-4);\n  color: red;\n}\n')
  })

  test('adds a line in the rule\'s own indent, fixing a missing last semicolon', () => {
    expect(edit('.card {\n    color: red\n}\n', '.card', 'gap', '1rem')).toBe('.card {\n    color: red;\n    gap: 1rem;\n}\n')
  })

  test('keeps a one-line rule on one line', () => {
    expect(edit('.a { color: red; }', '.a', 'gap', '0')).toBe('.a { color: red; gap: 0; }')
  })

  test('writes an empty rule out on its own lines', () => {
    expect(edit('.a {}\n', '.a', 'gap', '0')).toBe('.a {\n  gap: 0;\n}\n')
  })

  test('removes a declaration with its line', () => {
    expect(edit('.a {\n  color: red;\n  gap: 0;\n}\n', '.a', 'color', null)).toBe('.a {\n  gap: 0;\n}\n')
    expect(edit('.a { color: red; gap: 0; }', '.a', 'color', null)).toBe('.a { gap: 0; }')
  })

  test('keeps !important when the value changes', () => {
    expect(edit('.a { color: red !important; }', '.a', 'color', 'blue')).toBe('.a { color: blue !important; }')
  })

  test('adds a rule at the end in the sheet\'s indent', () => {
    const css = '.a {\n    color: red;\n}'
    expect(applyEdits(css, [planNewRule(parseCss(css), 'title', { 'font-size': '2rem' })])).toBe('.a {\n    color: red;\n}\n\n.title {\n    font-size: 2rem;\n}\n')
  })
})

describe('tokens', () => {
  test('come from :root and @theme, sorted by what they hold', () => {
    const tokens = readTokens(parseCss(':root {\n  --space-4: 1rem;\n  --ink: #111;\n  --radius-md: 8px;\n  --font-size-lg: 1.25rem;\n  --text-muted: oklch(0.5 0 0);\n}\n.x { --local: 1px; }\n@theme { --font-weight-bold: 700; }'), 'src/index.css')
    expect(tokens.map(t => [t.name, t.kind])).toEqual([
      ['--space-4', 'space'], ['--ink', 'color'], ['--radius-md', 'radius'], ['--font-size-lg', 'size'], ['--text-muted', 'color'], ['--font-weight-bold', 'weight'],
    ])
  })

  test('the value wins over the name', () => {
    expect(classifyToken('--text-body', '1rem')).toBe('size')
    expect(classifyToken('--text-body', '#222')).toBe('color')
  })
})

const CARD = `import styles from './Card.module.css'\n\nexport function Card() {\n  return (\n    <article className={styles.card}>\n      <h2 className="title">Hello</h2>\n      <p>Body</p>\n    </article>\n  )\n}\n`

describe('the layer\'s own rule', () => {
  const root = project({
    'src/Card.tsx': CARD,
    'src/Card.module.css': '.card {\n  padding: 1rem;\n}\n',
    'src/index.css': ':root {\n  --space-4: 1rem;\n}\n.title {\n  font-size: 2rem;\n}\n',
  })
  const css = new CssProject(root, ['src/index.css'])
  const parsed = parseJsx(CARD, 'src/Card.tsx')
  const node = (id: string) => parsed.index.get(id)!.ir

  test('reads the CSS module import and the module class', () => {
    expect(parsed.cssModules).toEqual({ styles: './Card.module.css' })
    expect(node('r0')).toMatchObject({ classSource: 'module', moduleClasses: [{ binding: 'styles', name: 'card' }], classes: [] })
  })

  test('reads behind a condition are kept, but marked and left off the canvas', () => {
    const src = `import styles from './C.module.css'\nexport const C = ({ on }) => <><i className={on ? \`\${styles.a} \${styles.b}\` : styles.a} /><b className={cn(styles.a, on && styles.c)} /></>\n`
    const p = parseJsx(src, 'src/C.tsx')
    expect(p.index.get('r0.0')!.ir.moduleClasses).toEqual([{ binding: 'styles', name: 'a' }, { binding: 'styles', name: 'b', sometimes: true }])
    expect(p.index.get('r0.1')!.ir.moduleClasses).toEqual([{ binding: 'styles', name: 'a' }, { binding: 'styles', name: 'c', sometimes: true }])
    expect(renderNode(p.index.get('r0.0')!.ir, { moduleClass: canvasModuleClass })).toContain('class="styles__a"')
  })

  test('a module class with a rule is the own rule', () => {
    expect(css.stateOf(node('r0'), 'src/Card.tsx', parsed.cssModules, CARD)).toEqual({
      target: { file: 'src/Card.module.css', className: 'card', module: true, exists: true, shared: false, line: 1 },
      declarations: { padding: '1rem' },
    })
  })

  test('a global class with a rule is the own rule, marked shared', () => {
    expect(css.stateOf(node('r0.0'), 'src/Card.tsx', parsed.cssModules, CARD).target).toMatchObject({ file: 'src/index.css', className: 'title', shared: true, exists: true })
  })

  test('a layer with no rule gets a new class in the module it already imports', () => {
    expect(css.stateOf(node('r0.1'), 'src/Card.tsx', parsed.cssModules, CARD).target).toEqual({
      file: 'src/Card.module.css', className: 'text', module: true, exists: false, shared: false,
      attach: { binding: 'styles', specifier: './Card.module.css', addImport: false },
    })
  })

  test('a class worked out at runtime can\'t be placed', () => {
    const src = 'export const A = ({ c }) => <div className={c}>x</div>\n'
    const p = parseJsx(src, 'src/A.tsx')
    expect(css.stateOf(p.index.get('r0')!.ir, 'src/A.tsx', {}, src).target).toBeNull()
  })

  test('new class names read well and never collide', () => {
    const n = parsed.index.get('r0.0')!.ir
    expect(suggestClassName(n, new Set())).toBe('heading')
    expect(suggestClassName(n, new Set(['heading', 'heading2']))).toBe('heading3')
    expect(suggestClassName(node('r0'), new Set())).toBe('root')
  })
})

describe('writing a change', () => {
  test('edits the module rule and leaves the JSX alone', () => {
    const root = project({ 'src/Card.tsx': CARD, 'src/Card.module.css': '.card {\n  padding: 1rem;\n}\n' })
    const plan = planCssWrite(new CssProject(root, []), 'src/Card.tsx', CARD, [{ op: 'setDeclaration', id: 'r0', property: 'padding', value: '2rem' }])
    expect(plan.source).toBe(CARD)
    expect(plan.sheets.get('src/Card.module.css')).toBe('.card {\n  padding: 2rem;\n}\n')
  })

  test('a layer with no rule: new module, import and className, together', () => {
    const src = `import { useState } from "react";\n\nexport function Hero() {\n  return <section><h1>Hi</h1></section>;\n}\n`
    const root = project({ 'src/Hero.tsx': src })
    const plan = planCssWrite(new CssProject(root, []), 'src/Hero.tsx', src, [
      { op: 'setDeclaration', id: 'r0.0', property: 'font-size', value: 'var(--size-xl)' },
      { op: 'setDeclaration', id: 'r0.0', property: 'color', value: 'var(--ink)' },
    ])
    expect(plan.source).toBe(`import { useState } from "react";\nimport styles from "./Hero.module.css";\n\nexport function Hero() {\n  return <section><h1 className={styles.title}>Hi</h1></section>;\n}\n`)
    expect(plan.sheets.get('src/Hero.module.css')).toBe('.title {\n  font-size: var(--size-xl);\n  color: var(--ink);\n}\n')
  })

  test('adds the module class beside plain classes and other module reads', () => {
    const cases: [string, string][] = [
      ['<p className="lead">x</p>', '<p className={`lead ${styles.text}`}>x</p>'],
      ['<p className={cn("a", on && "b")}>x</p>', '<p className={cn("a", on && "b", styles.text)}>x</p>'],
    ]
    for (const [before, after] of cases) {
      const src = `import styles from './X.module.css'\nexport const X = ({ on }) => <div>${before}</div>\n`
      const root = project({ 'src/X.tsx': src, 'src/X.module.css': '.base {\n  color: red;\n}\n' })
      const plan = planCssWrite(new CssProject(root, []), 'src/X.tsx', src, [{ op: 'setDeclaration', id: 'r0.0', property: 'gap', value: '1rem' }])
      expect(plan.source).toContain(after)
    }
  })

  test('adds a module read to one already there, through the patch', () => {
    const src = `import styles from './X.module.css'\nexport const X = () => <p className={styles.base}>x</p>\n`
    expect(patchJsx(src, 'src/X.tsx', [{ op: 'addModuleClass', id: 'r0', binding: 'styles', name: 'text' }]).source)
      .toContain('<p className={`${styles.base} ${styles.text}`}>x</p>')
    expect(patchJsx(src, 'src/X.tsx', [{ op: 'addModuleClass', id: 'r0', binding: 'styles', name: 'is-on' }]).source)
      .toContain('${styles["is-on"]}')
  })

  test('refuses a value that could break out of the declaration', () => {
    const root = project({ 'src/Card.tsx': CARD, 'src/Card.module.css': '.card {}\n' })
    expect(() => planCssWrite(new CssProject(root, []), 'src/Card.tsx', CARD, [{ op: 'setDeclaration', id: 'r0', property: 'color', value: 'red; } body { display: none' }])).toThrow("isn't a single CSS value")
  })
})

describe('the canvas', () => {
  test('scopes module selectors and keeps :global', () => {
    expect(scopeSelector('.card > .title:hover, :global(.dark) .card', 'styles')).toBe('.styles__card > .styles__title:hover, .dark .styles__card')
  })

  test('renders module reads with the same names the CSS uses', () => {
    const parsed = parseJsx(CARD, 'src/Card.tsx')
    expect(renderNode(parsed.roots[0]!, { moduleClass: canvasModuleClass })).toContain('class="styles__card"')
  })

  test('global sheets in order with local imports inlined, then the file\'s modules', () => {
    const root = project({
      'src/index.css': '@import "./tokens.css";\n@import url("https://fonts.example/x.css");\nbody { margin: 0 }\n',
      'src/tokens.css': ':root { --ink: #111 }\n',
      'src/Card.module.css': '.card { color: var(--ink) }\n',
    })
    const { css, notes } = buildCanvasCss(new CssProject(root, ['src/index.css']), 'src/Card.tsx', { styles: './Card.module.css' })
    expect(css).toBe(':root { --ink: #111 }\n\n\nbody { margin: 0 }\n\n.styles__card { color: var(--ink) }\n')
    expect(notes[0]).toContain('from the web')
  })
})

describe('global stylesheets', () => {
  test('follow the app from index.html in load order, modules excluded', () => {
    const root = project({
      'index.html': '<link rel="stylesheet" href="/reset.css"><script type="module" src="/src/main.tsx"></script>',
      'reset.css': '',
      'src/main.tsx': 'import "./index.css"\nimport App from "./App"\n',
      'src/index.css': '',
      'src/App.tsx': 'import "./App.css"\nimport s from "./App.module.css"\n',
      'src/App.css': '',
      'src/App.module.css': '',
      'src/Orphan.tsx': 'import "./z.css"\n',
      'src/z.css': '',
    })
    const files = ['index.html', 'reset.css', 'src/App.css', 'src/App.module.css', 'src/App.tsx', 'src/Orphan.tsx', 'src/index.css', 'src/main.tsx', 'src/z.css']
    expect(findGlobalStylesheets(root, files)).toEqual(['reset.css', 'src/index.css', 'src/App.css', 'src/z.css'])
  })
})

describe('controls', () => {
  const controls = buildCssControls([{ name: '--space-4', value: '1rem', kind: 'space', file: 'a.css' }])
  const get = (id: string) => controls.find(c => c.id === id)!

  test('offer the project\'s tokens, else a stock scale', () => {
    expect(get('padding').options.map(o => o.value)).toEqual(['', 'var(--space-4)'])
    expect(get('radius').options.length).toBeGreaterThan(3)
  })

  test('read the own rule and write one declaration', () => {
    const state = { target: { file: 'a.css', className: 'a', module: true, exists: true, shared: false }, declarations: { padding: '1rem' } }
    expect(cssValue(get('padding'), state.declarations)).toBe('1rem')
    expect(changeCssControl(get('padding'), 'r0', state, '1rem')).toBeNull()
    expect(changeCssControl(get('padding'), 'r0', state, '')?.op).toEqual({ op: 'setDeclaration', id: 'r0', property: 'padding', value: null })
    expect(get('gap').appliesTo!({ display: 'flex' })).toBe(true)
    expect(get('gap').appliesTo!({})).toBe(false)
  })
})

describe('end to end', () => {
  test('a plain CSS project opens, styles, and writes through the module', async () => {
    const root = project({
      'package.json': JSON.stringify({ name: 'plain', dependencies: { react: '19' } }),
      'index.html': '<script type="module" src="/src/main.tsx"></script>',
      'src/main.tsx': 'import "./index.css"\nimport { Card } from "./Card"\n',
      'src/index.css': ':root {\n  --space-6: 1.5rem;\n}\n',
      'src/Card.tsx': CARD,
      'src/Card.module.css': '.card {\n  padding: 1rem;\n}\n',
    })
    const scan = scanProject(root)
    expect(scan.styling).toBe('css')
    expect(scan.stylesheets).toEqual(['src/index.css'])
    const styling = stylingFromScan(scan)
    const doc = await openDocument(root, 'src/Card.tsx', styling)
    expect(doc.styling).toBe('css')
    expect(doc.tokens.map(t => t.name)).toEqual(['--space-6'])
    expect(doc.nodeStyles['r0']?.declarations).toEqual({ padding: '1rem' })
    expect(doc.css).toContain('.styles__card')
    expect(doc.frames[0]!.body).toContain('styles__card')

    const { document, linesChanged } = await writeEdits(root, 'src/Card.tsx', doc.version, [
      { op: 'setDeclaration', id: 'r0', property: 'padding', value: 'var(--space-6)' },
      { op: 'setDeclaration', id: 'r0.1', property: 'color', value: 'gray' },
    ], styling)
    expect(readFileSync(path.join(root, 'src/Card.module.css'), 'utf8')).toBe('.card {\n  padding: var(--space-6);\n}\n\n.text {\n  color: gray;\n}\n')
    expect(readFileSync(path.join(root, 'src/Card.tsx'), 'utf8')).toContain('<p className={styles.text}>Body</p>')
    expect(document.nodeStyles['r0.1']?.declarations).toEqual({ color: 'gray' })
    expect(linesChanged).toBe(6) // one in the JSX, five in the module
  })
})
