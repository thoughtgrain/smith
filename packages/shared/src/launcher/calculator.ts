/**
 * The launcher's calculator: arithmetic parsed by hand, ported from Lookout's Calculator.swift.
 *
 * It only knows numbers, `+ − × ÷ ^ %`, parentheses, a few functions and constants, so whatever is
 * typed into the launcher can only ever be arithmetic. It never calls `eval` or `Function`.
 *
 *   expression  = term (("+" | "-") term)*
 *   term        = unary (("*" | "/" | "of" | implicit) unary)*
 *   unary       = ("-" | "+") unary | power   so -2^2 is -4
 *   power       = postfix ("^" unary)?        right associative: 2^3^2 = 2^9
 *   postfix     = primary "%"?
 *   primary     = number | constant | function "(" expression ")" | "(" expression ")"
 *
 * "200 + 10%" is 220, the way a receipt reads, and "15% of 80" is 12.
 *
 * Pure, so the renderer can use it.
 */

import { convertUnits } from './units.ts'

export interface CalcAnswer {
  value: number
  /** A unit symbol for conversions, null for plain numbers */
  unit: string | null
  /** The input, tidied for display: "48 × 1.0825" */
  expression: string
}

const MAX_INPUT = 200
const MAX_DEPTH = 32

const FUNCTIONS: Record<string, (x: number) => number> = {
  sqrt: Math.sqrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil,
  sin: Math.sin, cos: Math.cos, tan: Math.tan, ln: Math.log, log: Math.log10, log2: Math.log2,
}
const CONSTANTS: Record<string, number> = { pi: Math.PI, 'π': Math.PI, e: Math.E }

const isDigit = (c: string | undefined): c is string => !!c && c >= '0' && c <= '9'
const isLetter = (c: string | undefined): c is string => !!c && /\p{L}/u.test(c)

/** A bare number or a version string ("2.4.1") isn't a sum: it needs an operator, a function or a constant */
export function looksLikeMath(text: string): boolean {
  if (/[+\-*/×÷^%()−]/.test(text)) return true
  const lower = text.toLowerCase()
  return Object.keys(FUNCTIONS).some(f => lower.includes(`${f}(`)) || lower.includes(' of ')
}

export function tidy(text: string): string {
  return text.replace(/\*/g, ' × ').replace(/\//g, ' ÷ ').replace(/ {2,}/g, ' ').trim()
}

export function evaluate(input: string): CalcAnswer | null {
  const text = input.trim()
  if (text.length > MAX_INPUT || !/[0-9]/.test(text)) return null
  const conversion = convertUnits(text)
  if (conversion) return conversion
  if (!looksLikeMath(text)) return null
  const value = parseExpression(text)
  if (value === null || !Number.isFinite(value)) return null
  return { value, unit: null, expression: tidy(text) }
}

/** Parses a whole expression; null when anything is left over or doesn't parse */
export function parseExpression(text: string): number | null {
  const p = new Parser(text)
  return p.parse()
}

class Parser {
  private readonly chars: string[]
  private index = 0
  private depth = 0

  constructor(text: string) {
    this.chars = Array.from(text)
  }

  parse(): number | null {
    const value = this.expression()
    if (value === null) return null
    this.skipSpaces()
    return this.index === this.chars.length ? value : null
  }

  private expression(): number | null {
    let value = this.term()
    if (value === null) return null
    for (;;) {
      this.skipSpaces()
      const op = this.peek()
      if (op !== '+' && op !== '-' && op !== '−') return value
      this.index++
      const start = this.index
      const right = this.term()
      if (right === null) return null
      // "a + b%" means a plus b percent of a
      if (this.lastTokenWasPercent(start)) value += (op === '+' ? 1 : -1) * value * right
      else value += op === '+' ? right : -right
    }
  }

  private term(): number | null {
    let value = this.unary()
    if (value === null) return null
    for (;;) {
      this.skipSpaces()
      const op = this.peek()
      if (op !== undefined && '*×/÷'.includes(op) && !(op === '*' && this.peek(1) === '*')) {
        this.index++
        const right = this.unary()
        if (right === null) return null
        if (op === '/' || op === '÷') {
          if (right === 0) return null
          value /= right
        } else {
          value *= right
        }
      } else if (this.consumeWord('of')) {
        const right = this.unary()
        if (right === null) return null
        value *= right
      } else if (op === '(') {
        // Implicit multiplication: 2(3 + 4)
        const right = this.unary()
        if (right === null) return null
        value *= right
      } else {
        return value
      }
    }
  }

  /** Minus binds looser than ^, as on paper: -2^2 is -4, and 2^-1 is 0.5 */
  private unary(): number | null {
    this.skipSpaces()
    const op = this.peek()
    if (op === '-' || op === '−' || op === '+') {
      this.index++
      const value = this.unary()
      if (value === null) return null
      return op === '+' ? value : -value
    }
    return this.power()
  }

  private power(): number | null {
    const base = this.postfix()
    if (base === null) return null
    this.skipSpaces()
    if (this.peek() === '^' || (this.peek() === '*' && this.peek(1) === '*')) {
      this.index += this.peek() === '^' ? 1 : 2
      const exponent = this.unary()
      if (exponent === null) return null
      const result = Math.pow(base, exponent)
      return Number.isFinite(result) ? result : null
    }
    return base
  }

  private postfix(): number | null {
    const value = this.primary()
    if (value === null) return null
    this.skipSpaces()
    if (this.peek() === '%') {
      this.index++
      return value / 100
    }
    return value
  }

  private primary(): number | null {
    this.skipSpaces()
    const c = this.peek()
    if (c === undefined) return null
    if (c === '(') {
      this.depth++
      if (this.depth >= MAX_DEPTH) return null
      this.index++
      const value = this.expression()
      this.skipSpaces()
      if (this.peek() !== ')') return null
      this.index++
      this.depth--
      return value
    }
    if (isDigit(c) || c === '.') return this.number()
    if (isLetter(c) || c === 'π') {
      const word = this.readWord().toLowerCase()
      if (word in CONSTANTS) return CONSTANTS[word]!
      const fn = FUNCTIONS[word]
      if (fn) {
        this.skipSpaces()
        if (this.peek() !== '(') return null
        const argument = this.primary()
        if (argument === null) return null
        const result = fn(argument)
        return Number.isFinite(result) ? result : null
      }
    }
    return null
  }

  private number(): number | null {
    let text = ''
    for (let c = this.peek(); isDigit(c) || c === '.' || c === '_' || c === ','; c = this.peek()) {
      // Commas only as thousands separators: exactly three digits must follow
      if (c === ',') {
        const group = [this.peek(1), this.peek(2), this.peek(3)]
        if (!group.every(isDigit) || isDigit(this.peek(4))) return null
        this.index++
        continue
      }
      if (c !== '_') text += c
      this.index++
    }
    // Scientific notation: 6.02e23
    const e = this.peek()
    if ((e === 'e' || e === 'E') && (isDigit(this.peek(1)) || this.peek(1) === '-')) {
      text += 'e'
      this.index++
      if (this.peek() === '-') { text += '-'; this.index++ }
      while (isDigit(this.peek())) { text += this.peek(); this.index++ }
    }
    if (!/^(\d+\.?\d*|\.\d+)(e-?\d+)?$/.test(text)) return null
    return Number(text)
  }

  private lastTokenWasPercent(start: number): boolean {
    let position = this.index - 1
    while (position >= start && this.chars[position] === ' ') position--
    return position >= start && this.chars[position] === '%'
  }

  private readWord(): string {
    let word = ''
    for (let c = this.peek(); isLetter(c) || isDigit(c) || c === 'π'; c = this.peek()) {
      word += c
      this.index++
    }
    return word
  }

  private consumeWord(word: string): boolean {
    const saved = this.index
    this.skipSpaces()
    if (this.readWord().toLowerCase() === word) return true
    this.index = saved
    return false
  }

  private skipSpaces(): void {
    while (this.peek() === ' ') this.index++
  }

  private peek(offset = 0): string | undefined {
    return this.chars[this.index + offset]
  }
}

/** Up to 10 significant digits, grouped for the locale, no float noise (0.1 + 0.2 shows 0.3) */
export function formatNumber(value: number, locale?: string): string {
  if (Number.isInteger(value) && Math.abs(value) < 1e15) return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value)
  if (Math.abs(value) >= 1e15 || (Math.abs(value) < 1e-6 && value !== 0)) {
    return new Intl.NumberFormat(locale, { notation: 'scientific', maximumSignificantDigits: 10 }).format(value)
  }
  return new Intl.NumberFormat(locale, { maximumSignificantDigits: 10 }).format(value)
}

/** What goes on the clipboard: no grouping separators, so it pastes into spreadsheets and code as a number */
export function plainNumber(value: number): string {
  if (Number.isInteger(value) && Math.abs(value) < 1e15) return String(value)
  return String(Number(value.toPrecision(10)))
}
