import { occupied } from '@ra2remake/engine/apps/briefing.js'
import {
  footprint,
  partners,
  ring,
  siteClear,
  type Point,
  type Row,
} from '@ra2remake/engine/modules/tactics/api.js'
import type { Briefing } from '../../bot.js'
import { distance, type Front } from '../front.js'
import { groundFire } from '../geography.js'
import type { Plan } from './plan.js'

// Tsunami has no land front. The first lab can otherwise spend the entire
// shipyard budget on air units before the coast has any protection.
export function openHarbor(f: Front, dockReady: (id: string) => boolean) {
  const { h, products } = f
  if (
    !f.mapPlan?.port ||
    f.land ||
    f.tick >= 6600 ||
    f.threats.length ||
    !f.has('factory') ||
    !f.has('proc') ||
    !f.has('radar') ||
    !h.fundsPerPeriod ||
    h.credits < 1800 ||
    h.low ||
    h.queues.structure.length ||
    f.queue.has('structure') ||
    f.my.some((r) => products[r.type]!.producers.includes('naval'))
  )
    return
  const dock = f.choices.find((id) => products[id]!.producers.includes('naval'))
  if (dock && dockReady(dock)) f.plan(h.supply - h.demand + products[dock]!.power < 0 ? f.power : dock)
}

// All relocation markers denote the centre of the deployed yard. Keep
// enough clear land for the full foundation, including unseen starting ore.
function plot(
  b: Briefing,
  type: string,
  goal: Point,
  rows: readonly Row[],
  reachable: (p: Point) => boolean,
) {
  const d = b.products[type]
  if (!d) return
  const blocked = occupied(b, rows, b.minerals, undefined, b.sites)
  for (let n = 0; n <= 4; n++)
    for (const p of ring(goal, 1, 1, n)) {
      const origin = { x: p.x - Math.floor(d.width / 2), y: p.y - Math.floor(d.height / 2) }
      if (reachable(p) && siteClear(b, d, b.units[type]!.movement, origin, blocked)) return p
    }
  return
}

export function firstYard(
  b: Briefing,
  plan: Plan | undefined,
  car: Row,
  rows: readonly Row[],
  credits: number,
  connected: (p: Point) => boolean,
) {
  if (plan?.settle && distance(car, plan.spawn) <= 4 ** 2) {
    // The pad under the MCV is already reserved by the scenario. Do not
    // let the vehicle itself turn an intentional in-place start into a move.
    if (!distance(car, plan.settle)) return plan.settle
    // The starting MCV will move to the centre and screenPlot moves its
    // scouts off the foundation. Keep all other blockers, including allies.
    const blockers = rows.filter(
      (r) => r.id !== car.id && !(r.own && b.units[r.type]!.tags.includes('scout')),
    )
    return plot(b, b.products[car.type]!.deploy, plan.settle, blockers, connected)
  }
  const order = plan?.relocation
  if (!plan || order?.phase !== 'start' || credits < 6500 || distance(car, plan.spawn) > 4 ** 2) return
  return plot(b, b.products[car.type]!.deploy, order.at, rows, connected)
}

// Advance past the foundation. A fast tank parked on the destination
// forces the MCV to move again and leaves it exposed to a first wave.
export function guardPlot(f: Front) {
  const post = f.mapPlan?.picket
  const plot = f.mapPlan?.settle
  if (!post || !plot || f.tick >= 1800 || f.yard || !f.mcvs.length || distance(f.home, plot) > 4 ** 2)
    return
  for (const unit of f.force) {
    const movement = f.units[unit.type]!.movement
    if (
      movement === 'air' ||
      f.tag(unit.type, 'scout') ||
      f.assigned.has(unit.id) ||
      !f.connected(movement, unit, post)
    )
      continue
    if (f.idle(unit) && distance(unit, post) > 2 ** 2) f.move(unit, post, true)
    else f.assigned.add(unit.id)
  }
}

// In Land Rush the first scouts can reach the far bank and turn back
// through the same two-cell bridge as their own MCV. Screen the far side
// of its destination until it deploys, leaving the foundation clear.
export function screenPlot(f: Front, scout: Row, spawn: Point) {
  const d = distance(scout, f.home)
  if (!f.idle(scout) || (d >= 4 ** 2 && d <= 8 ** 2)) return
  const point = [...ring(f.home, 1, 1, 5)]
    .sort((a, b) => distance(b, spawn) - distance(a, spawn))
    .find((p) => {
      const k = p.y * f.b.width + p.x
      return (
        !f.blocked().has(k) &&
        !f.roads.bridgeLanes.has(k) &&
        f.connected('foot', scout, p) &&
        f.roads.walk(scout, p)
      )
    })
  if (point) {
    f.blocked().add(point.y * f.b.width + point.x)
    f.move(scout, point)
  }
}

// A second start can cover the centre without committing both allied
// yards. Delay the long southern crossing until two escorts are present.
export function relocate(f: Front) {
  const { mapPlan: plan, b, yard, h, tick, home } = f
  const order = plan?.relocation
  if (
    !plan ||
    !order ||
    order.phase === 'start' ||
    !b.redeploy ||
    !yard ||
    f.count('yard') !== 1 ||
    tick < 1800 ||
    tick > 8100 ||
    !f.ready(yard) ||
    yard.hp < yard.maxHp ||
    f.threats.length ||
    !f.has('barracks') ||
    !f.has('proc') ||
    h.low ||
    h.queues.structure.length ||
    distance(home, plan.spawn) > 6 ** 2
  )
    return
  // A refinery can finish one decision before the free truck emerges.
  if (!f.miners.length && !f.refineries.some((r) => b.products[r.type]!.bonus && r.combat?.construction))
    return
  const { at } = order
  const near = b.starts.some(
    (p, i) =>
      i + 1 !== f.info.player &&
      !h.eliminatedPlayers.includes(i + 1) &&
      distance(p, at) < distance(home, at) &&
      (partners(b.teams, i + 1, f.info.player) || distance(p, at) < 30 ** 2),
  )
  if (near) return
  const escort = order.phase === 'escort'
  if (escort ? !f.factories || h.credits < 600 : f.factories || h.credits < 2500) return
  const tanks = escort
    ? f.armor
        .filter(
          (r) =>
            f.tag(r.type, 'tank') && !f.assigned.has(r.id) && distance(r, home) < 22 ** 2 && f.idle(r),
        )
        .slice(0, 2)
    : []
  if (escort && tanks.length < 2) return
  const mcv = f.products[yard.type]!.deploy
  if (!mcv) return
  const safe = groundFire(f)
  const goal = plot(
    b,
    yard.type,
    at,
    f.rows,
    (p) => f.connected(b.units[mcv]!.movement, home, p) && !safe(p, 4),
  )
  if (!goal) return
  const cleared = f.roads.vehicleObstacles().copy()
  for (const p of footprint(yard, b.products[yard.type]!)) cleared.delete(p.y * b.width + p.x)
  const path = f.roads.path({ ...home, type: mcv }, goal, 0, cleared)
  if (!path || path.length > 95 || path.some((p) => safe(p, 2))) return
  for (const tank of tanks) f.move(tank, goal, true)
  f.issue(yard, 'order:move', { x: goal.x, y: goal.y })
  return tanks.map((r) => r.id)
}

// Packing replaces the yard with a new entity. Pick that vehicle up
// on the following decision. Leave room to deploy on the last leg.
export function guardConvoy(f: Front, ids: readonly number[]) {
  const car = f.mcvs[0]
  if (f.tick > 10800 || (f.yard ? f.ready(f.yard) : !car)) return
  for (const [i, id] of ids.entries()) {
    const tank = f.armor.find((r) => r.id === id)
    if (!tank || f.assigned.has(id)) continue
    f.assigned.add(id)
    if (!car || tank.own!.order.kind === 'attack') continue
    const order = car.own!.order
    const at = order.kind === 'move' ? order.destination : car
    if (distance(car, at) > 12 ** 2) {
      const mission = tank.own!.status?.mission
      if (mission?.kind !== 'escort' || mission.target !== car.id)
        f.issue(tank, 'order:follow', { target: car.id })
    } else {
      const flank = { x: at.x + (i ? 5 : -5), y: at.y }
      if (
        f.connected(f.units[tank.type]!.movement, tank, flank) &&
        !f.foundations().has(flank.y * f.b.width + flank.x)
      )
        f.move(tank, flank, true)
    }
  }
}

// Seed a single empty truck. Inspect only revealed gems, never the
// current contents of a distant deposit. Leave the other trucks on ore.
export function workGems(f: Front, directedMiner: number | undefined) {
  const seam = f.mapPlan?.gems
  if (!seam || f.tick > 9600 || !f.miners.length) return
  const truck = f.miners[0]!
  const state = truck.own!.status
  if (state?.cargo) return
  // The harvester may choose a different cell to get around a blocked
  // refinery exit. Reissuing the same seam while empty resets that path.
  // Allow another suggestion only after it has picked up cargo.
  if (truck.id === directedMiner) return directedMiner
  const m = state?.mission
  if (
    f.threats.length ||
    !f.ready(truck) ||
    f.assigned.has(truck.id) ||
    state?.pathBlocked ||
    distance(truck, seam) > 26 ** 2 ||
    f.tag(truck.type, 'slave-mine') ||
    (!f.idle(truck) &&
      (m?.kind !== 'gather' || m.returning || (m.target && distance(m.target, seam) < 5 ** 2)))
  )
    return
  const target = f.h.fields
    .filter(
      (p) =>
        p.kind === 'gem' &&
        distance(p, seam) <= 7 ** 2 &&
        f.connected(f.units[truck.type]!.movement, truck, p),
    )
    .sort((a, b) => distance(a, truck) - distance(b, truck))[0]
  if (!target || (m?.kind === 'gather' && m.target && distance(m.target, target) === 0)) return
  const path = f.roads.path(truck, target)
  const unsafe = groundFire(f)
  if (!path || path.length > 32 || path.some((p) => unsafe(p, 1))) return
  f.issue(truck, 'order:harvest', { x: target.x, y: target.y })
  return truck.id
}
