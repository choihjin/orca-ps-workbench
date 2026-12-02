import { TIERS } from './naming'
import type { Tier } from './protocol'

// solved.ac levels: 1 is Bronze V, 30 is Ruby I, five to a tier.
const STEPS = ['V', 'IV', 'III', 'II', 'I']

export function isLevel(level: unknown): level is number {
  return typeof level === 'number' && Number.isInteger(level) && level >= 1 && level <= TIERS.length * STEPS.length
}

export function tierOf(level: number | null): Tier | null {
  return isLevel(level) ? TIERS[Math.floor((level - 1) / STEPS.length)]! : null
}

export function levelName(level: number | null): string | null {
  return isLevel(level) ? `${tierOf(level)} ${STEPS[(level - 1) % STEPS.length]}` : null
}

/** The mark of a level, drawn by tools/tier-marks.py: the tier's colour with the step in it (5 for V … 1 for I). */
export function markOf(level: number | null): string | null {
  const tier = tierOf(level)
  return tier === null ? null : `assets/tier/${tier.toLowerCase()}-${STEPS.length - ((level! - 1) % STEPS.length)}.png`
}

export const TIER_MARKS: readonly string[] = Array.from({ length: TIERS.length * STEPS.length }, (_, i) => markOf(i + 1)!)
