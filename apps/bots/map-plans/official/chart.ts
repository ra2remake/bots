import type { Point } from '@ra2remake/engine/modules/tactics/api.js'
import type { MapBook, Position } from '../plan.js'

export const p = (x: number, y: number): Point => ({ x, y })

export type Start = Position & {
  /** An alternate mine if an enemy shares this tight starting plateau. */
  refuge?: { at: Point; mine: Point } | { at: Point; gems: Point }
  /** Replacement orders when a particular neighbour is an ally. Distances
   * and resource targets are measured from the partner-specific site. */
  cover?: Omit<Position, 'spawn'> & { ally: number; roads?: readonly number[] }
  /** Leave a shared derrick or gem field to a closer allied patrol. */
  coveredBy?: number
  /** Cost to each physical slot, including the exposed stretch on bridges.
   * Zero denotes this slot or an unreachable destination. */
  roads?: readonly number[]
  /** Deep-water markers and the slots each body of water can threaten. */
  coasts?: readonly [Point, number[]][]
}

type Orders = Omit<Start, 'spawn' | 'build'> & { build?: Point | false }

// Extend the first buildings towards the chosen field unless a congested
// start needs its normal layout (build: false) or a different direction.
export function slot(x: number, y: number, { build, ...orders }: Orders): Start {
  const aim = build ?? orders.gems ?? orders.mine ?? orders.growth
  return { spawn: p(x, y), ...orders, ...(aim && { build: aim }) }
}

export type Chart = Omit<MapBook, 'slots'> & {
  mode: 'standard' | 'duel' | 'megawealth' | 'navalwar'
  slots: readonly Start[]
}

export function chart(
  id: string,
  name: string,
  mode: Chart['mode'],
  slots: Start[],
  chooseFront?: Chart['chooseFront'],
): [string, Chart] {
  return [id, { name, mode, slots, ...(chooseFront && { chooseFront }) }]
}
