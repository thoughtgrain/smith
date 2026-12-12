/**
 * Unit conversion for the launcher: "256 kb in bytes", "5 ft to cm", "72f in c". Converts only
 * within one kind of unit. Data sizes follow Finder: kB is 1,000 bytes and KiB is 1,024. There's
 * no currency, because rates would need the network.
 *
 * Ported from Lookout's UnitConversion (which used Foundation's Measurement); the factors below
 * are the same SI and US customary definitions.
 */

import type { CalcAnswer } from './calculator.ts'
import { formatNumber, parseExpression } from './calculator.ts'

type Kind = 'data' | 'length' | 'mass' | 'temperature' | 'duration' | 'volume' | 'speed'

interface Unit {
  kind: Kind
  symbol: string
  /** Multiply by this to get the kind's base unit (bytes, metres, grams, seconds, litres, m/s) */
  factor: number
}

const u = (kind: Kind, symbol: string, factor: number): Unit => ({ kind, symbol, factor })

/** Case-sensitive names first, where case means something (MB vs Mb) */
const EXACT: Record<string, Unit> = {
  B: u('data', 'B', 1), b: u('data', 'bit', 1 / 8),
  kB: u('data', 'kB', 1e3), KB: u('data', 'kB', 1e3), kb: u('data', 'kB', 1e3),
  MB: u('data', 'MB', 1e6), mb: u('data', 'MB', 1e6),
  GB: u('data', 'GB', 1e9), gb: u('data', 'GB', 1e9),
  TB: u('data', 'TB', 1e12), tb: u('data', 'TB', 1e12),
  Mb: u('data', 'Mb', 1e6 / 8), Gb: u('data', 'Gb', 1e9 / 8),
}

const INCH = 0.0254
const FOOT = 0.3048
const POUND = 453.59237
const US_GALLON = 3.785411784
const US_CUP = 0.2365882365
const US_FL_OZ = 0.0295735295625

const ALIASES: Record<string, Unit> = {
  byte: EXACT.B!, bytes: EXACT.B!, bit: EXACT.b!, bits: EXACT.b!,
  kib: u('data', 'KiB', 1024), mib: u('data', 'MiB', 1024 ** 2), gib: u('data', 'GiB', 1024 ** 3), tib: u('data', 'TiB', 1024 ** 4),
  kilobytes: EXACT.kB!, megabytes: EXACT.MB!, gigabytes: EXACT.GB!, terabytes: EXACT.TB!,
  mm: u('length', 'mm', 1e-3), cm: u('length', 'cm', 1e-2), m: u('length', 'm', 1), km: u('length', 'km', 1e3),
  in: u('length', 'in', INCH), inch: u('length', 'in', INCH), inches: u('length', 'in', INCH), '"': u('length', 'in', INCH),
  ft: u('length', 'ft', FOOT), foot: u('length', 'ft', FOOT), feet: u('length', 'ft', FOOT), "'": u('length', 'ft', FOOT),
  yd: u('length', 'yd', 0.9144), mi: u('length', 'mi', 1609.344), mile: u('length', 'mi', 1609.344), miles: u('length', 'mi', 1609.344),
  mg: u('mass', 'mg', 1e-3), g: u('mass', 'g', 1), kg: u('mass', 'kg', 1e3),
  oz: u('mass', 'oz', POUND / 16), lb: u('mass', 'lb', POUND), lbs: u('mass', 'lb', POUND),
  c: u('temperature', '°C', 1), '°c': u('temperature', '°C', 1), celsius: u('temperature', '°C', 1),
  f: u('temperature', '°F', 1), '°f': u('temperature', '°F', 1), fahrenheit: u('temperature', '°F', 1),
  k: u('temperature', 'K', 1), kelvin: u('temperature', 'K', 1),
  ms: u('duration', 'ms', 1e-3), s: u('duration', 's', 1), sec: u('duration', 's', 1),
  min: u('duration', 'min', 60), h: u('duration', 'hr', 3600), hr: u('duration', 'hr', 3600), hours: u('duration', 'hr', 3600),
  ml: u('volume', 'mL', 1e-3), l: u('volume', 'L', 1), cup: u('volume', 'cup', US_CUP), cups: u('volume', 'cup', US_CUP),
  floz: u('volume', 'fl oz', US_FL_OZ), gal: u('volume', 'gal', US_GALLON),
  kmh: u('speed', 'km/h', 1000 / 3600), 'km/h': u('speed', 'km/h', 1000 / 3600), mph: u('speed', 'mph', 1609.344 / 3600),
  'm/s': u('speed', 'm/s', 1),
}

export function unitFor(name: string): Unit | null {
  return EXACT[name] ?? ALIASES[name.toLowerCase()] ?? null
}

function toKelvin(value: number, symbol: string): number {
  if (symbol === '°C') return value + 273.15
  if (symbol === '°F') return (value - 32) * 5 / 9 + 273.15
  return value
}

function fromKelvin(value: number, symbol: string): number {
  if (symbol === '°C') return value - 273.15
  if (symbol === '°F') return (value - 273.15) * 9 / 5 + 32
  return value
}

const PATTERN = /^\s*(.+?)\s*([a-zA-Z°µ"']+[a-zA-Z0-9/]*)\s+(?:in|to|as|=)\s+([a-zA-Z°µ"']+[a-zA-Z0-9/]*)\s*$/

export function convertUnits(text: string): CalcAnswer | null {
  const m = PATTERN.exec(text)
  if (!m) return null
  const from = unitFor(m[2]!)
  const to = unitFor(m[3]!)
  if (!from || !to || from.kind !== to.kind) return null
  const amount = parseExpression(m[1]!)
  if (amount === null) return null
  const value = from.kind === 'temperature'
    ? fromKelvin(toKelvin(amount, from.symbol), to.symbol)
    : amount * from.factor / to.factor
  if (!Number.isFinite(value)) return null
  // Float noise from the factors (5 ft is 152.4 cm, not 152.40000000000003)
  const clean = Number(value.toPrecision(12))
  return { value: clean, unit: to.symbol, expression: `${formatNumber(amount)} ${from.symbol} → ${to.symbol}` }
}
