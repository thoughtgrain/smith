/**
 * The launcher core (docs/lookout/plan.md, phase 1): Lookout's calculator, unit conversion,
 * fuzzy match, learned picks and ranking, pure so both Quick Ask's panel and the main-process
 * providers can use them.
 */

export * from './types.ts'
export { evaluate, looksLikeMath, tidy, formatNumber, plainNumber, parseExpression, type CalcAnswer } from './calculator.ts'
export { convertUnits, unitFor } from './units.ts'
export { matchScore, normalize, wordStarts, subsequenceGaps } from './match.ts'
export { recordPick, pickBoost, decayed, type PickEntry, type PickTable } from './picks.ts'
export { rankResults, kindOrder, type RankOptions, type RankedResults } from './rank.ts'
