/**
 * Fitness on Home: daily numbers from Apple Health. A Mac has no Health store (HealthKit doesn't
 * run on macOS), so an iPhone Shortcut saves one small JSON file per day to iCloud Drive and Smith
 * reads the folder. Nothing goes through anyone else's server.
 *
 * Browser-safe: the day shape and the parser, which accepts the Shortcut's file loosely (numbers
 * as numbers or text, a few alternative key names) because Shortcuts' Dictionary action and
 * people's edits vary. The server side is server-core handlers/rpc/fitness.ts.
 *
 * A day file, every field but date optional:
 *   { "date": "2026-12-14", "steps": 8412, "exerciseMinutes": 46, "activeEnergy": 520,
 *     "sleepHours": 7.2, "restingHeartRate": 58, "weight": 72.4, "weightUnit": "kg",
 *     "workouts": [{ "type": "Running", "minutes": 32, "distanceKm": 5.1 }] }
 */

export interface FitnessWorkout {
  type: string
  minutes: number
  distanceKm?: number
}

export interface FitnessDay {
  /** Local date, yyyy-mm-dd */
  date: string
  steps?: number
  exerciseMinutes?: number
  /** kcal */
  activeEnergy?: number
  sleepHours?: number
  restingHeartRate?: number
  weight?: number
  weightUnit?: 'kg' | 'lb'
  workouts?: FitnessWorkout[]
}

export interface FitnessData {
  folder: string | null
  /** Newest last, at most FITNESS_DAYS */
  days: FitnessDay[]
  problem?: 'no-folder' | 'missing' | 'empty' | 'unreadable'
}

export const FITNESS_DAYS = 30

/** Where the Shortcut saves, inside the home folder (iCloud Drive › Smith › Health). */
export const FITNESS_DEFAULT_SUBPATH = 'Library/Mobile Documents/com~apple~CloudDocs/Smith/Health'

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** A number from a number or text: "8,412" and "8 412" are thousands, "7,25" is a decimal comma. */
function textNumber(text: string): number {
  let t = text.trim().replace(/[\s\u00a0\u202f]/g, '')
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?/.test(t)) t = t.replace(/,/g, '')
  else if (/^-?\d+,\d+/.test(t)) t = t.replace(',', '.')
  const m = t.match(/^-?\d+(\.\d+)?/)
  return m ? Number(m[0]) : NaN
}

function num(value: unknown, min: number, max: number): number | undefined {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? textNumber(value) : NaN
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 100) / 100 : undefined
}

function pick(obj: Record<string, unknown>, ...keys: string[]): unknown {
  for (const k of keys) {
    for (const actual of Object.keys(obj)) {
      if (actual.toLowerCase().replace(/[\s_-]/g, '') === k.toLowerCase()) return obj[actual]
    }
  }
  return undefined
}

/** One day from a parsed file, or null when it has no usable date. */
export function parseFitnessDay(raw: unknown, fallbackDate?: string): FitnessDay | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const o = raw as Record<string, unknown>
  const dateRaw = pick(o, 'date', 'day')
  const date = typeof dateRaw === 'string' && DATE.test(dateRaw.trim()) ? dateRaw.trim() : fallbackDate
  if (!date || !DATE.test(date)) return null

  const day: FitnessDay = { date }
  const set = <K extends keyof FitnessDay>(key: K, value: FitnessDay[K] | undefined) => { if (value !== undefined) day[key] = value }
  set('steps', num(pick(o, 'steps', 'stepCount'), 0, 200_000))
  set('exerciseMinutes', num(pick(o, 'exerciseMinutes', 'exercise', 'activeMinutes', 'appleExerciseTime'), 0, 1440))
  set('activeEnergy', num(pick(o, 'activeEnergy', 'activeCalories', 'activeEnergyBurned'), 0, 20_000))
  set('sleepHours', num(pick(o, 'sleepHours', 'sleep'), 0, 24))
  set('restingHeartRate', num(pick(o, 'restingHeartRate', 'restingHR'), 20, 250))
  set('weight', num(pick(o, 'weight', 'bodyMass'), 10, 700))
  const unit = pick(o, 'weightUnit', 'unit')
  if (day.weight !== undefined && (unit === 'kg' || unit === 'lb')) day.weightUnit = unit

  const workouts = pick(o, 'workouts')
  if (Array.isArray(workouts)) {
    const list = workouts
      .map(w => (w && typeof w === 'object' ? (w as Record<string, unknown>) : null))
      .filter((w): w is Record<string, unknown> => !!w)
      .map(w => {
        const minutes = num(pick(w, 'minutes', 'duration'), 0, 1440)
        const type = pick(w, 'type', 'name')
        if (minutes === undefined) return null
        const distanceKm = num(pick(w, 'distanceKm', 'distance'), 0, 1000)
        return { type: typeof type === 'string' && type.trim() ? type.trim().slice(0, 60) : 'Workout', minutes, ...(distanceKm !== undefined ? { distanceKm } : {}) }
      })
      .filter((w): w is FitnessWorkout => !!w)
      .slice(0, 20)
    if (list.length) day.workouts = list
  }
  return day
}

/**
 * Every day in a file: one day object, an array of them, or `{ "days": [...] }`. A file named
 * yyyy-mm-dd.json gives its days that date when they don't carry one.
 */
export function parseFitnessFile(text: string, fileName: string): FitnessDay[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return []
  }
  const fromName = fileName.match(/(\d{4}-\d{2}-\d{2})/)?.[1]
  const list = Array.isArray(parsed) ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { days?: unknown }).days) ? (parsed as { days: unknown[] }).days
    : [parsed]
  return list.map(d => parseFitnessDay(d, list.length === 1 ? fromName : undefined)).filter((d): d is FitnessDay => !!d)
}

/** Days merged by date (a later file's fields win), newest last, the last `limit`. */
export function mergeFitnessDays(days: readonly FitnessDay[], limit = FITNESS_DAYS): FitnessDay[] {
  const by = new Map<string, FitnessDay>()
  for (const d of days) by.set(d.date, { ...(by.get(d.date) ?? {}), ...d })
  return [...by.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-limit)
}
