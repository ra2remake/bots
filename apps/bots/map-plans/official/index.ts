import { partners, type Point, type Row } from '@ra2remake/engine/modules/tactics/api.js'
import type { Briefing } from '../../../bot.js'
import type { Front } from '../../front.js'
import { opening, type Plan } from '../plan.js'
import type { Chart, Start } from './chart.js'
import { standard } from './standard.js'
import { landRush } from './land-rush.js'
import { wealth } from './wealth.js'
import { inland, naval } from './naval.js'

export const officialBooks: ReadonlyMap<string, Chart> = new Map([
  ...standard,
  ...landRush,
  ...wealth,
  ...naval,
])

const gap = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2
type Starts = readonly (Start | undefined)[]

// The scenario moves an MCV off cliffs, ore and other foundations. In
// Land Rush the search order changes which nearby pads are still free.
// Keep exact matches. Assign the others together: grabbing the nearest
// vacant pad can leave the last MCV facing a detour across the whole group.
function seats(b: Briefing, chart: Chart) {
  const indices = b.starts.map((p) => chart.slots.findIndex((s) => !gap(s.spawn, p)))
  if (chart.mode !== 'duel' || !indices.includes(-1)) return indices
  // Each state represents a set of occupied positions. At most eight
  // positions in this pack, once per briefing, never in the tick loop.
  const used = indices.reduce((mask, j) => (j < 0 ? mask : mask | (1 << j)), 0)
  type Assignment = { cost: number; slots: number[] }
  let choices = new Map<number, Assignment>([[used, { cost: 0, slots: indices }]])
  for (const [i, p] of b.starts.entries()) {
    if (indices[i] !== -1) continue
    const next = new Map<number, Assignment>()
    for (const [mask, partial] of choices) {
      for (const [j, s] of chart.slots.entries()) {
        const bit = 1 << j
        if (mask & bit) continue
        const assigned = mask | bit
        const cost = partial.cost + gap(p, s.spawn) + gap(p, s.settle ?? s.spawn)
        if (cost >= (next.get(assigned)?.cost ?? Infinity)) continue
        const slots = partial.slots.slice()
        slots[i] = j
        next.set(assigned, { cost, slots })
      }
    }
    choices = next
  }
  let best: Assignment | undefined
  for (const choice of choices.values()) if (!best || choice.cost < best.cost) best = choice
  if (best) return best.slots
  return indices
}

// Start markers only apply to unexplored fronts. Concrete targets, lost
// bridges and the final sweep remain the field commander's responsibility.
function approach(f: Front, support: readonly Row[], starts: Starts, slots: readonly number[]) {
  if (!f.land || f.visible(f.objective) || !f.starts.includes(f.objective)) return
  const us = f.info.player
  const costs = starts[us - 1]?.roads
  if (!costs) return
  let best: Point | undefined
  let score = Infinity
  for (const q of f.starts) {
    const j = f.b.starts.findIndex((p) => !gap(p, q))
    const slot = slots[j]
    if (slot === undefined || slot < 0) continue
    const road = costs[slot]
    if (!road || f.visible(q) || !f.connected('track', f.home, q)) continue
    const reinforcement = support.filter((r) => gap(r, q) < 24 ** 2 && !f.near(r)).length
    const underFire = f.armedEnemies.some((r) => r.owner === j + 1 && f.near(r))
    // Leave the shorter lane to a closer ally, but join an attack that
    // is already in contact. Never split up in response to a home raid.
    const covered =
      !underFire &&
      reinforcement < 2 &&
      starts.some(
        (s, i) =>
          i + 1 !== us &&
          s?.roads?.[slot] &&
          s.roads[slot] + 7 < road &&
          partners(f.b.teams, us, i + 1) &&
          !f.h.eliminatedPlayers.includes(i + 1) &&
          f.connected('track', s.spawn, q),
      )
    const guards = f.armedEnemies.filter((r) => gap(r, q) < 18 ** 2).length
    const cost =
      road +
      (covered ? 19 : 0) +
      Math.min(24, guards * 4) -
      Math.min(35, reinforcement * 8) -
      (underFire ? 48 : 0)
    if (cost < score) {
      score = cost
      best = q
    }
  }
  return best
}

function landFirst(mode: Chart['mode'], from: Start, other: Start, slot: number) {
  if (mode === 'navalwar') return false
  if (mode === 'megawealth') return true
  if (!from.roads) return gap(from.spawn, other.spawn) < 85 ** 2
  const road = from.roads[slot]
  return !!road && road < 85
}

export function officialPlans(b: Briefing, chart: Chart): (Plan | undefined)[] {
  const slots = seats(b, chart)
  // Five standard maps also support Naval War. The map ID stays the same,
  // but the rules put both main battle tanks above the production cap.
  const navalRules =
    chart.mode === 'standard' && (b.products?.htnk?.tech ?? 0) > 10 && (b.products?.mtnk?.tech ?? 0) > 10
  const squad = navalRules && inland.get(b.mapId)
  const starts: Starts = slots.map((slot, i) => {
    const start = chart.slots[slot]
    if (!start?.cover) return start
    const { ally, ...orders } = start.cover
    const partner = slots.indexOf(ally - 1)
    if (partner < 0 || !partners(b.teams, i + 1, partner + 1)) return start
    return { spawn: start.spawn, ...orders }
  })
  const chooseFront =
    chart.chooseFront ?? ((f: Front, support: readonly Row[]) => approach(f, support, starts, slots))
  const plans = starts.map((s, i): Plan | undefined => {
    if (!s) return
    const { coasts, roads, refuge, cover, coveredBy, ...markers } = s
    const enemy = (j: number) => !partners(b.teams, i + 1, j + 1)
    const neighbor = coveredBy === undefined ? -1 : slots.indexOf(coveredBy - 1)
    if (neighbor >= 0 && !enemy(neighbor)) delete markers.contest
    const identity = { name: chart.name, spawn: b.starts[i]!, slot: slots[i]! + 1 }
    if (
      refuge &&
      b.starts.some((p, j) => enemy(j) && gap(p, s.spawn) < 18 ** 2) &&
      b.starts.every((p, j) => i === j || gap(p, refuge.at) > 20 ** 2)
    ) {
      const { at, ...field } = refuge
      // The original site's road table and neutral priorities would
      // send the first troops back through the enemy base.
      return { ...identity, settle: at, build: 'mine' in field ? field.mine : field.gems, ...field }
    }
    const basin = coasts?.find(([, targets]) =>
      slots.some((slot, j) => targets.includes(slot + 1) && enemy(j)),
    )
    if (basin) {
      markers.port = basin[0]
      markers.secondaryCoast =
        !navalRules &&
        starts.some((other, j) => other && enemy(j) && landFirst(chart.mode, s, other, slots[j]!))
    }
    if (squad) markers.landSquad = basin ? 6 : squad
    const fastTech = chart.mode === 'standard' && !navalRules && !markers.growth && !markers.portBeforeLab
    const orders = fastTech ? opening(b, markers) : markers
    return {
      ...orders,
      ...identity,
      ...((chart.chooseFront || (roads && b.starts.length > 2)) && { chooseFront }),
    }
  })
  divideClaims(b, plans)
  return plans
}

function divideClaims(b: Briefing, plans: (Plan | undefined)[]) {
  // Give each engineer a different first job. A second choice must not
  // displace a partner with a primary claim, even when players are shuffled.
  const claims = plans.flatMap((plan, i) =>
    !plan
      ? []
      : [plan.claim, plan.second].flatMap((at, rank) =>
          at ? [{ i, plan, at, rank, cost: gap(plan.settle ?? plan.spawn, at) }] : [],
        ),
  )
  claims.sort((a, b) => a.rank - b.rank || a.cost - b.cost || a.plan.slot - b.plan.slot)
  const taken: typeof claims = []
  for (const claim of claims) {
    const { i, plan, at } = claim
    const allocated = taken.find((a) => !gap(a.at, at) && partners(b.teams, a.i + 1, i + 1))
    if (!allocated) taken.push(claim)
    else if (claim.rank === 0) {
      delete plan.claim
      if (!plan.enclosed) delete plan.gate
    } else delete plan.second
  }
  for (const plan of plans) {
    if (plan && !plan.claim && plan.second) {
      plan.claim = plan.second
      delete plan.second
    }
  }
}
