import type { Point, Row } from '@ra2remake/engine/modules/tactics/api.js'
import type { Briefing } from '../../bot.js'
import type { Front } from '../front.js'

// Slot numbers in the editor are not player indices in a shuffled match.
// All coordinates here are simulation cells in the original map, never pixels.
export type Position = {
  spawn: Point
  /** First building chain, refinery preference, and a scoutable gem seam. */
  build?: Point
  mine?: Point
  gems?: Point
  /** A published ore generator on a map that starts with empty fields. */
  growth?: Point
  port?: Point
  /** On isolated islands, use local oil to open the naval lane after radar. */
  portBeforeLab?: boolean
  /** The shore is optional while land approaches need a garrison. */
  secondaryCoast?: boolean
  /** Riflemen and heavy infantry to group for a connected inland front in Naval War. */
  landSquad?: number
  /** Separate landing for a resource that is not on the starting island. */
  landing?: Point
  /** Reserve a distinct buildable plot in a Land Rush cluster. */
  settle?: Point
  /** Post for the initial escort, outside the future yard's footprint. */
  picket?: Point
  /** A high-value neutral, then a secondary claim. Both still require a safe path. */
  claim?: Point
  second?: Point
  /** Destructible perimeter of the first claim or a later enclosed site. */
  gate?: Point
  enclosed?: Point
  /** An alternate first leg for a column, evaluated against known defences. */
  flank?: Point
  contest?: Point
  relocation?: { phase: 'start' | 'refinery' | 'escort'; at: Point }
}
export type MapBook = {
  name: string
  slots: readonly Position[]
  chooseFront?: (f: Front, support: readonly Row[]) => Point | undefined
}
export type Plan = Position & Omit<MapBook, 'slots'> & { slot: number }
export function opening(b: Briefing, position: Position): Position {
  // A well-funded duel can reach the lab and launch a raid without
  // detouring for income. Retain terrain-specific flanks and breaches.
  if (b.starts.length === 2 && b.startingCredits >= 30000) {
    const { spawn, flank, gate } = position
    const claim = position.enclosed ?? position.claim
    return { spawn, ...(flank && { flank }), ...(gate && claim && { gate, claim }) }
  }
  return position
}
