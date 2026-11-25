// Rendered text contrast for the playground preview (used by audit.cjs): every element with its own text, its colour
// against the background it actually sits on (ancestor fills alpha-blended, colour-mix and oklab
// resolved through a canvas). Large text (24px, or 18.66px bold) needs 3:1, the rest 4.5:1.
module.exports.audit = async function audit(page, scopeSelector, label) {
  return page.evaluate(({ scopeSelector, label }) => {
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
    const rgba = css => {
      if (!css || css === 'transparent') return [0, 0, 0, 0]
      ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = '#000'; ctx.fillStyle = css
      ctx.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
      return [r, g, b, a / 255]
    }
    const blend = (top, bottom) => {
      const a = top[3] + bottom[3] * (1 - top[3])
      if (a === 0) return [0, 0, 0, 0]
      return [0, 1, 2].map(i => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a).concat(a)
    }
    const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]) }
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
    const bgOf = el => {
      const chain = []
      for (let n = el; n; n = n.parentElement) chain.push(n)
      let bg = rgba(getComputedStyle(document.body).backgroundColor)
      if (bg[3] < 1) bg = blend(bg, [255, 255, 255, 1])
      for (const n of chain.reverse()) {
        const c = rgba(getComputedStyle(n).backgroundColor)
        if (c[3] > 0) bg = blend(c, bg)
      }
      return bg
    }
    const hex = c => '#' + c.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('')
    const scope = document.querySelector(scopeSelector) || document.body
    const out = []
    const seen = new Set()
    for (const el of scope.querySelectorAll('*')) {
      const own = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim()
      if (!own) continue
      const st = getComputedStyle(el)
      if (st.visibility === 'hidden' || st.display === 'none' || el.closest('[aria-hidden="true"]') && el.closest('svg')) continue
      const r = el.getBoundingClientRect()
      if (r.width === 0 || r.height === 0) continue
      let opacity = 1
      for (let n = el; n; n = n.parentElement) opacity *= parseFloat(getComputedStyle(n).opacity)
      const bg = bgOf(el)
      let fg = rgba(st.color)
      fg = blend([fg[0], fg[1], fg[2], fg[3] * opacity], bg)
      const size = parseFloat(st.fontSize), bold = parseInt(st.fontWeight) >= 700
      const need = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5
      const disabled = el.closest('button:disabled, [aria-disabled="true"], .cm-placeholder')
      const v = ratio(fg, bg)
      const key = `${own.slice(0, 40)}|${hex(fg)}|${hex(bg)}`
      if (seen.has(key)) continue
      seen.add(key)
      if (v + 1e-6 < need) out.push({ label, text: own.slice(0, 50), ratio: +v.toFixed(2), need, fg: hex(fg), bg: hex(bg), cls: (el.className?.baseVal ?? el.className ?? '').toString().slice(0, 70), disabled: !!disabled })
    }
    // Selected text: the selection layer sits behind the text, not under it in the tree
    const sel = document.querySelector('.cm-selectionBackground')
    if (sel) {
      const line = document.querySelector('.cm-line')
      const bg = blend(rgba(getComputedStyle(sel).backgroundColor), bgOf(line))
      for (const name of ['--text', '--text-secondary', '--text-tertiary', '--accent-text', '--mark-text']) {
        const fg = rgba(getComputedStyle(document.documentElement).getPropertyValue(name))
        const v = ratio(fg, bg)
        if (v < 4.5) out.push({ label, text: `selected text in ${name}`, ratio: +v.toFixed(2), need: 4.5, fg: hex(fg), bg: hex(bg), cls: 'cm-selectionBackground' })
      }
    }
    return out
  }, { scopeSelector, label })
}
