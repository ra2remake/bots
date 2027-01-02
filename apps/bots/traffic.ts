import {
  building,
  footprint,
  nearest,
  ring,
  type Point,
  type Row,
} from '@ra2remake/engine/modules/tactics/api.js'
import { distance, groundReach, localReach, type Front } from './front.js'
import { groundFire } from './geography.js'
import { columnGoal } from './column.js'
import { repairLane } from './bridges.js'

// The crew of a demolished building can appear inside its intact wall.
// A new wave cannot reach them. Open just one unneeded section, only
// when that single change gives the squad a route out of the enclosure.
function releaseSurvivors(f: Front) {
  const trapped = f.my.filter(
    (r) =>
      r.own?.status?.pathBlocked &&
      f.idle(r) &&
      f.ready(r) &&
      !r.combat?.deployed &&
      !f.assigned.has(r.id) &&
      f.units[r.type]!.movement === 'foot' &&
      f.tag(r.type, 'basic'),
  )
  if (trapped.length < 3) return false
  const walls = f.my.filter(
    (w) => f.tag(w.type, 'wall') && f.products[w.type]!.sellable && f.ready(w) && !f.assigned.has(w.id),
  )
  if (!walls.length) return false
  const fixed = f.foundations()
  const seen = new Set<number>()
  for (const lead of trapped) {
    if (seen.has(lead.id) || !walls.some((w) => distance(w, lead) <= 4 ** 2)) continue
    const reach = (gap?: Row) =>
      localReach(
        f.b,
        lead,
        'foot',
        6,
        (x, y) => (x !== gap?.x || y !== gap.y) && fixed.has(y * f.b.width + x),
      )
    const inside = reach()
    const group = trapped.filter((r) => distance(r, lead) <= 5 ** 2 && inside(r))
    for (const r of group) seen.add(r.id)
    if (group.length < 3) continue
    const rim = [...ring(lead, 1, 1, 6)]
    if (rim.some(inside)) continue
    for (const wall of walls) {
      if (distance(lead, wall) > 5 ** 2 || ![...ring(wall)].some(inside)) continue
      // Never breach another standing building's perimeter, including
      // a wall shared by two adjacent installations.
      if (
        f.rows.some(
          (b) =>
            !f.tag(b.type, 'wall') &&
            building(f.products[b.type]!) &&
            distance(wall, nearest(wall, b, f.products[b.type]!)) <= 2,
        )
      )
        continue
      if (!rim.some(reach(wall)) || groundFire(f)(wall)) continue
      f.issue(wall, 'order:sell')
      return true
    }
  }
  return false
}

// An old layout, a capture or a teammate's construction can already
// have cut off a whole wave. Only sell a redundant, secondary production
// building if removing that one footprint proves a route to the front.
export function reopenRoad(f: Front, wave: ReadonlySet<number>, sites: Row[]) {
  // A placement sent this tick may be rejected. Wait for its observed footprint.
  if (f.tick % 300 || f.reserved.size) return
  if (releaseSurvivors(f) || !f.land || f.threats.length || !sites.length || wave.size < 3) return
  const { b, products, units, objective, roads } = f
  const area = roads.zones('track').at
  const groups = new Map<number, Row[]>()
  for (const r of f.armor) {
    if (
      !wave.has(r.id) ||
      !f.idle(r) ||
      f.assigned.has(r.id) ||
      units[r.type]!.movement !== 'track' ||
      r.combat?.deployed ||
      distance(r, f.home) > 36 ** 2
    )
      continue
    const id = area(r)
    if (!id) continue
    const group = groups.get(id)
    if (group) group.push(r)
    else groups.set(id, [r])
  }
  for (const [id, group] of groups) {
    if (group.length < 3) continue
    const lead = group[0]!
    const range = Math.max(6, ...group.map((r) => groundReach(f, r)))
    if (
      !f.connected('track', lead, objective) ||
      roads.approach(lead, objective, range) ||
      sites.some((s) => roads.approach(lead, nearest(lead, s, products[s.type]!), range))
    )
      continue
    const value = group.reduce((sum, r) => sum + units[r.type]!.cost, 0)
    const fixed = roads.vehicleObstacles()
    let best: { building: Row; cost: number; steps: number } | undefined
    for (const r of f.my) {
      const d = products[r.type]!
      if (
        d.group !== 'structure' ||
        !d.sellable ||
        (!f.profile[r.type]!.factory && !f.provides(r.type, 'barracks')) ||
        r.own!.status?.primary ||
        r.combat?.passengers ||
        !f.ready(r) ||
        f.assigned.has(r.id) ||
        b.sites.some((s) => s.type === r.type && !distance(s, r))
      )
        continue
      // Leave two other producers in service for a small detachment.
      const cost = units[r.type]!.cost
      if (cost > value || (best && cost > best.cost)) continue
      const others = f.my.filter((other) => other !== r && other.type === r.type && f.ready(other))
      if (
        others.length < (group.length < 5 ? 2 : 1) ||
        ![...ring(r, d.width, d.height)].some((p) => area(p) === id)
      )
        continue
      const open = fixed.copy()
      for (const p of footprint(r, d)) open.delete(p.y * b.width + p.x)
      const route = roads.path(lead, objective, 6, open)
      if (!route?.some((p) => fixed.has(p.y * b.width + p.x))) continue
      if (!best || cost < best.cost || route.length < best.steps)
        best = { building: r, cost, steps: route.length }
    }
    if (best) {
      f.issue(best.building, 'order:sell')
      return
    }
  }
}

// A miner in the docking phase far from the ramp can reserve alternating
// refineries across a divide and divert the whole fleet. Request a fresh
// approach by road, leaving ordinary returns and final turns alone.
function directDelivery(f: Front) {
  if (f.tick % 180 || f.h.credits >= 1500 || f.refineries.length < 2) return
  const depots = f.refineries.filter(
    (b) => f.truckDepot(b.type) && f.ready(b) && f.products[b.type]!.unload,
  )
  if (depots.length < 2) return
  for (const r of f.miners) {
    const s = r.own!.status,
      m = s?.mission
    if (
      m?.kind !== 'gather' ||
      !m.returning ||
      !m.target ||
      m.phase !== 'docking' ||
      m.depot ||
      !s?.cargo ||
      r.own!.order.kind !== 'move' ||
      f.units[r.type]!.movement !== 'track' ||
      f.tag(r.type, 'chrono') ||
      f.assigned.has(r.id) ||
      !f.ready(r) ||
      distance(r, m.target) < 8 ** 2
    )
      continue
    let best: { depot: Row; steps: number; pad: Point } | undefined
    for (const depot of depots) {
      const off = f.products[depot.type]!.unload!
      const pad = { x: depot.x + off.x, y: depot.y + off.y }
      const steps = f.roads.path(r, pad)?.length
      if (steps && (!best || steps < best.steps)) best = { depot, steps, pad }
    }
    if (!best || groundFire(f)(best.pad) || !f.roads.path(r, best.pad, 0, f.parkedTraffic(r))) continue
    f.issue(r, 'order:enter', { target: best.depot.id })
    return
  }
}

// A guard across the refinery exit can send every empty truck on a
// lap of the map. Compare the two routes near departure, and only make
// room for a major detour caused by units on the first few cells.
function departureLane(f: Front) {
  if (f.tick % 90 || !f.refineries.length || f.h.credits >= 1500) return
  const guards = f.my.filter(
    (u) => f.idle(u) && (u.combat?.deployed || (f.repairCar(u) && !u.combat?.moving && f.ready(u))),
  )
  // A vehicle bound for a repair bay and the last empty truck can
  // sidestep in lockstep. The bay cannot help until the truck earns
  // some credits. Leave active repairs and ordinary traffic alone.
  const patients =
    f.h.credits < 100 && !f.h.fundsPerPeriod && f.miners.length === 1
      ? f.my.filter((u) => {
          const visit = u.own?.status?.mission
          return (
            visit?.kind === 'enter' &&
            f.units[u.type]!.movement === 'track' &&
            f.my.some((d) => d.id === visit.target && f.tag(d.type, 'depot'))
          )
        })
      : []
  if (!guards.length && !patients.length) return
  const key = (p: Point) => p.y * f.b.width + p.x
  for (const r of f.miners) {
    const status = r.own?.status,
      m = status?.mission
    if (
      m?.kind !== 'gather' ||
      m.returning ||
      !m.target ||
      status?.cargo ||
      r.own?.order.kind !== 'move' ||
      f.units[r.type]!.movement !== 'track' ||
      !f.ready(r) ||
      f.assigned.has(r.id) ||
      !f.refineries.some((d) => distance(r, f.center(d)) <= 7 ** 2)
    )
      continue
    const path = f.roads.path(r, m.target)
    if (!path?.length || path.length > 48) continue
    const lane = new Set(path.slice(0, 10).map(key))
    const oncoming = patients.find((u) => {
      const walk = u.own!.order
      return (
        key(u) === key(path[0]!) &&
        walk.kind === 'move' &&
        distance(r, walk.destination) < distance(u, walk.destination)
      )
    })
    if (oncoming) return { lane, truck: r, oncoming }
    const blockers = guards.filter((u) => lane.has(key(u)))
    if (!blockers.length) continue
    const traffic = f.parkedTraffic(r)
    if (traffic.has(key(m.target))) continue
    const detour = f.roads.path(r, m.target, 0, traffic)
    if (blockers.some((u) => u.combat?.deployed)) {
      if (!detour || detour.length >= path.length * 2 + 10) return { lane, truck: r }
    } else if (!detour && !r.combat?.moving) {
      // A pair of crewed repair cars can seal a one-cell outlet. Check
      // that moving only these idle cars reconnects the truck to its ore.
      for (const u of blockers) traffic.delete(key(u))
      if (f.roads.path(r, m.target, 0, traffic)) return { lane, truck: r }
    }
  }
  return undefined
}

// With no ore target, an empty miner can be trying to clear the pad
// at the same time as the next miner leaves for its field. If they
// sidestep together back onto the pad with a load waiting, end only
// the temporary move. The ordinary idle-miner rule resumes harvesting.
function freePad(f: Front) {
  if (f.h.credits >= 1500) return
  for (const r of f.miners) {
    const s = r.own!.status,
      m = s?.mission,
      step = r.combat?.moving
    if (
      !step ||
      m?.kind !== 'gather' ||
      m.returning ||
      m.target ||
      s?.cargo ||
      r.own!.order.kind !== 'move' ||
      !f.ready(r) ||
      f.assigned.has(r.id) ||
      f.units[r.type]!.movement !== 'track' ||
      !f.refineries.some((depot) => {
        const pad = f.products[depot.type]!.unload
        return pad && f.ready(depot) && step.x === depot.x + pad.x && step.y === depot.y + pad.y
      })
    )
      continue
    for (const other of f.miners) {
      const trip = other.own!.status?.mission,
        next = other.combat?.moving
      if (
        next &&
        trip?.kind === 'gather' &&
        !trip.returning &&
        trip.target &&
        !other.own!.status?.cargo &&
        distance(r, other) === 1 &&
        step.x - r.x === next.x - other.x &&
        step.y - r.y === next.y - other.y &&
        distance(other, r.own!.order.destination) < distance(r, r.own!.order.destination)
      ) {
        f.issue(r, 'order:stop')
        return
      }
    }
  }
}

// A truck can fail the dock reachability check far from the actual
// obstruction. Only ask guards to move if traffic closes every unload
// route and a route exists through the same permanent foundations.
function deliveryLane(f: Front) {
  if (f.tick % 90) return
  const queue = f.miners.filter((r) => {
    const m = r.own?.status?.mission
    return (
      m?.kind === 'gather' &&
      m.returning &&
      !m.target &&
      r.own?.status?.cargo &&
      r.own.order.kind === 'idle' &&
      !r.combat?.moving &&
      !r.combat?.working &&
      f.units[r.type]!.movement === 'track' &&
      f.ready(r)
    )
  })
  const waiting = queue[0]
  if (!waiting) return
  freePad(f)
  const key = (p: Point) => p.y * f.b.width + p.x
  // Two movers can sidestep together forever, even on a wide road. Only
  // divert a marching unit for a truck already holding the dock when
  // at least two other loaded trucks are waiting behind it.
  if (queue.length >= 2) {
    for (const r of f.miners) {
      const m = r.own!.status?.mission,
        order = r.own!.order
      if (
        m?.kind !== 'gather' ||
        !m.returning ||
        m.phase !== 'docking' ||
        order.kind !== 'move' ||
        !r.own!.status?.cargo ||
        f.tag(r.type, 'chrono')
      )
        continue
      const to = order.destination
      const oncoming = f.my.find((u) => {
        const walk = u.own!.order
        if (walk.kind !== 'move' || distance(u, r) > 2) return false
        const mission = u.own!.status?.mission
        // On a bend both vehicles may initially drive away from the
        // loading ramp. Only interrupt a tank if the two next steps
        // actually exchange places, not merely for passing alongside.
        if (
          mission?.kind === 'advance' &&
          f.tag(u.type, 'tank') &&
          f.units[u.type]!.movement === 'track'
        ) {
          const next = f.roads.path(u, walk.destination)?.[0]
          return next && key(next) === key(r)
        }
        return (
          !mission &&
          f.tag(u.type, 'basic') &&
          f.products[u.type]!.group === 'infantry' &&
          distance(u, to) < distance(r, to) &&
          distance(r, walk.destination) < distance(u, walk.destination)
        )
      })
      if (!oncoming) continue
      const path = f.roads.path(r, to)
      if (path?.length && key(path[0]!) === key(oncoming))
        return { lane: new Set(path.map(key)), oncoming }
    }
  }
  const traffic = f.parkedTraffic(waiting)
  let best: Point[] | undefined
  const pads = f.tag(waiting.type, 'chrono') ? new Set<number>() : undefined
  for (const r of f.refineries) {
    const offset = f.products[r.type]!.unload
    if (!offset || !f.ready(r)) continue
    const at = { x: r.x + offset.x, y: r.y + offset.y }
    // A Chrono Miner needs one free pad, not an overland route.
    // The other three sides are foundations. Clear the ramp as well
    // so a guard boxed into the pad has somewhere to go.
    if (pads) {
      if (!traffic.has(key(at))) return
      pads.add(key(at))
      if (at.x + 1 < f.b.width) pads.add(key(at) + 1)
      // After unloading, a truck may turn down the side of the apron.
      // A parked support vehicle there blocks every subsequent teleport.
      const leaving = f.miners.find(
        (u) => key(u) === key(at) && !u.combat?.moving && !u.own!.status?.cargo,
      )
      const order = leaving?.own!.order,
        mission = leaving?.own!.status?.mission
      if (leaving && order?.kind === 'move' && mission?.kind === 'gather' && !mission.returning) {
        const path = f.roads.path(leaving, order.destination)
        if (path) for (const step of path.slice(0, 3)) pads.add(key(step))
      }
      continue
    }
    // An adjacent truck can still be barred by an idle unit parked
    // right on the pad. Include that last cell in the route check.
    if (f.roads.path(waiting, at, 0, traffic)) return
    const path = f.roads.path(waiting, at)
    if (path?.length && (!best || path.length < best.length)) best = path
  }
  const lane = pads?.size ? pads : best && new Set(best.map(key))
  return lane && { lane, oncoming: undefined }
}

// After a failed automatic scan there may be no gather target left
// for departureLane to check. Move guards only when their absence
// actually reconnects the two ends and there is no open detour.
function blockedMineRoad(
  f: Front,
  truck: Row,
  goal: Point,
  max: number,
  parked?: ReturnType<Front['parkedTraffic']>,
) {
  const path = f.roads.path(truck, goal)
  if (!path?.length || path.length > max) return
  const key = (p: Point) => p.y * f.b.width + p.x
  const lane = new Set(path.map(key))
  const guards = f.my.filter(
    (r) =>
      lane.has(key(r)) &&
      !r.combat?.moving &&
      f.idle(r) &&
      (f.armor.includes(r) ||
        (truck.own && f.products[r.type]!.group === 'infantry' && !r.combat?.deployed)),
  )
  if (!guards.length || path.some((p) => groundFire(f)(p))) return
  const traffic = parked ?? f.parkedTraffic(truck)
  if (f.roads.path(truck, goal, 0, traffic)) return
  for (const r of guards) traffic.delete(key(r))
  return f.roads.path(truck, goal, 0, traffic) ? lane : undefined
}

// Stopping briefly after a delivery is normal. Check a whole idle
// fleet at its only bay, or the last truck at a cash-starved base.
function stalledFleet(f: Front) {
  if (!f.ore || f.refineries.length !== 1 || !f.miners.length || f.h.credits >= 1600) return
  const last = f.miners.length === 1
  if (last ? f.h.credits >= 400 || f.ore.limit === 0 : f.ore.limit !== undefined) return
  const bay = f.refineries[0]!
  const off = f.products[bay.type]!.unload
  if (!off || !f.ready(bay)) return
  for (const r of f.miners) {
    const s = r.own!.status
    if (
      r.combat?.moving ||
      r.combat?.working ||
      s?.cargo ||
      s?.mission?.kind !== 'gather' ||
      s.mission.returning ||
      !f.ready(r)
    )
      return
  }
  const pad = { x: bay.x + off.x, y: bay.y + off.y }
  const idle = f.miners.filter((r) => distance(r, pad) <= (last ? 12 : 8) ** 2 && !f.assigned.has(r.id))
  if (idle.length < (last ? 1 : 2)) return
  const ore = f.h.fields.filter((p) => distance(p, pad) <= 15 ** 2 && f.connected('track', pad, p))
  if (ore.length < 5) return
  const first = ore.sort((a, b) => distance(a, pad) - distance(b, pad))[0]!
  const lead = idle.sort((a, b) => distance(a, first) - distance(b, first))[0]!
  const parked = f.parkedTraffic(lead)
  const target = ore.find((p) => !parked.has(p.y * f.b.width + p.x)) ?? first
  return blockedMineRoad(f, lead, target, 20, parked)
}

function miningLane(f: Front) {
  if (f.tick % 225 || !f.ore || f.threats.length) return
  const exit = stalledFleet(f)
  if (exit) return exit
  // Allied orders and loads are private. Check only an observed
  // stationary truck and its owner's nearby bay. Chrono miners warp.
  for (const depot of f.teammates) {
    const u = f.products[depot.type]!.unload
    if (!u || !f.ready(depot) || !f.armor.some((r) => distance(r, depot) <= 10 ** 2 && f.idle(r)))
      continue
    const pad = { x: depot.x + u.x, y: depot.y + u.y }
    for (const r of f.teammates) {
      if (
        r.owner !== depot.owner ||
        !f.profile[r.type]!.miner ||
        f.tag(r.type, 'chrono') ||
        r.combat?.moving ||
        r.combat?.working ||
        distance(r, pad) < 3 ** 2 ||
        distance(r, pad) > 16 ** 2
      )
        continue
      const lane = blockedMineRoad(f, r, pad, 28)
      if (lane) return lane
    }
  }
  return undefined
}

// A tank guarding a teammate can park on the only cell where a miner
// can unload. Allied cargo and orders are private. Use the visible pad
// and a stationary truck, and only move our own idle screen.
function alliedPad(f: Front) {
  if (f.tick % 225) return
  for (const depot of f.teammates) {
    const offset = f.products[depot.type]!.unload
    if (!offset || !f.truckDepot(depot.type) || !f.ready(depot)) continue
    const x = depot.x + offset.x
    const y = depot.y + offset.y
    if (!f.armor.some((r) => r.x === x && r.y === y && f.idle(r) && !r.combat?.moving)) continue
    if (
      f.teammates.some(
        (r) =>
          r.owner === depot.owner && f.profile[r.type]!.miner && !r.combat?.moving && !r.combat?.working,
      )
    )
      return new Set([y * f.b.width + x])
  }
  return undefined
}

// A packed guard post can leave the square under a repair car as
// the only way out for recruits. Leave the car in place for an
// isolated path failure or while the base needs its support.
function stalledInfantry(f: Front) {
  if (f.tick % 225 || f.threats.length || !f.count('ifv')) return []
  const stuck = f.my.filter(
    (r) =>
      r.own!.status?.pathBlocked &&
      f.units[r.type]!.movement === 'foot' &&
      !r.combat?.deployed &&
      !f.profile[r.type]!.worker &&
      f.idle(r) &&
      f.ready(r) &&
      f.near(r),
  )
  return stuck.filter((r) => stuck.some((u) => u !== r && distance(u, r) <= 3 ** 2))
}

// A spy or repair IFV waiting for work can seal the gap between a
// barracks and a walled yard. Test the fixed terrain with and without
// the blocker, then check its proposed destination to avoid moving the jam.
function blockedExit(f: Front, blocked: Row[], waiting: Row[], infantry: Row[]) {
  if (f.tick % 225 || (!blocked.length && !infantry.length)) return
  // A stalled recruit may be the only one reporting failure. In
  // particular, a hover squad can retry its muster while a parking
  // order tries to clear the door. Check the actual outlet as well as
  // a queue. Keep every other parked vehicle in the reachability test.
  const recruits = f.threats.length
    ? []
    : blocked.filter((r) => {
        if (!f.near(r)) return false
        const robot = f.tag(r.type, 'robot') && !f.h.low && f.has('robot-control')
        if (!robot && f.units[r.type]!.movement !== 'track') return false
        if (waiting.length >= 3 && waiting.includes(r)) return true
        return robot && f.byExit(r)
      })
  // A miner can keep the gather mission forever after a field runs out.
  // Only consider an empty truck with no destination at the head of an
  // actual queue. Vehicles behind it may still be retrying their moves.
  const idleTrucks = !blocked.length
    ? []
    : f.miners.filter((r) => {
        const m = r.own!.status?.mission
        return (
          f.profile[r.type]!.miner &&
          !f.profile[r.type]!.slaveMine &&
          !r.combat?.working &&
          !r.combat?.moving &&
          !r.own!.status?.cargo &&
          r.own!.order.kind === 'idle' &&
          m?.kind === 'gather' &&
          !m.target &&
          !m.returning &&
          blocked.some((v) => distance(v, r) <= 2) &&
          f.armor.filter((v) => !v.combat?.moving && distance(v, r) <= 5 ** 2).length >= 3
        )
      })
  if (!recruits.length && !f.count('spy') && !f.count('ifv') && !idleTrucks.length) return
  // Many guards can be within eight cells of the same blocked exit.
  // Keep the original scan order but survey each recruit's traffic once.
  const lanes = new Map<Row, { traffic: ReturnType<Front['parkedTraffic']>; clear?: boolean }>()
  for (const guard of f.my) {
    const truck = idleTrucks.includes(guard)
    if ((!truck && !f.idle(guard)) || f.assigned.has(guard.id)) continue
    const specialist = f.tag(guard.type, 'spy') || f.repairCar(guard)
    if (!truck && !specialist && !f.armor.includes(guard)) continue
    const queue =
      infantry.length && f.repairCar(guard)
        ? [...blocked, ...infantry]
        : specialist || truck
          ? blocked
          : recruits
    for (const unit of queue) {
      const movement = f.units[unit.type]!.movement
      if (
        unit === guard ||
        (specialist
          ? distance(unit, guard) > 3 ** 2
          : Math.max(Math.abs(unit.x - guard.x), Math.abs(unit.y - guard.y)) > 8) ||
        (specialist && movement !== 'track' && movement !== 'foot')
      )
        continue
      const useTraffic = !specialist || movement === 'foot'
      let lane = useTraffic ? lanes.get(unit) : undefined
      if (useTraffic && !lane) lanes.set(unit, (lane = { traffic: f.parkedTraffic(unit) }))
      const fixed = lane?.traffic ?? f.roads.vehicleObstacles()
      const freed = lane ? guard.y * f.b.width + guard.x : -1
      const occupied = fixed.has(freed)
      if (occupied && lane?.clear) continue
      const rim = [...ring(unit, 1, 1, 8)]
      const open = (at?: Point) =>
        rim.some(
          localReach(
            f.b,
            unit,
            movement,
            8,
            (x, y) =>
              (x === at?.x && y === at.y) ||
              (y * f.b.width + x !== freed && fixed.has(y * f.b.width + x)),
          ),
        )
      // If the guard already occupies the cell, adding it back restores
      // exactly the same baseline for every other guard in this lane.
      const clear = occupied && lane ? (lane.clear ??= open(guard)) : open(guard)
      if (!clear && open()) return { guard, open }
    }
  }
  return undefined
}

// The pathfinder correctly waits for friendly units. A sentry planted
// in a one-cell lane, however, may never move without an explicit order.
// Move only our own idle screen, before it is assigned another guard post.
export function clearLane(f: Front, wave: ReadonlySet<number>, sites: Row[]) {
  if (f.tick % 45) return
  directDelivery(f)
  const dock = deliveryLane(f)
  const departure = !dock ? departureLane(f) : undefined
  const urgent = dock?.lane ?? departure?.lane ?? alliedPad(f)
  const mining = urgent ? undefined : miningLane(f)
  const delivery = urgent ?? mining
  const oncoming = dock?.oncoming ?? departure?.oncoming
  const infantry = stalledInfantry(f)
  if (
    !delivery &&
    !wave.size &&
    !f.teammates.length &&
    !f.gaps.size &&
    f.armor.length < 3 &&
    !infantry.length
  )
    return
  const stalled = f.armor.filter(
    (r) => f.idle(r) && r.own!.status?.pathBlocked && !r.combat?.deployed && !f.assigned.has(r.id),
  )
  const blocked = stalled.filter((r) => distance(r, f.home) <= 36 ** 2)
  const waiting = blocked.filter((r) => wave.has(r.id))
  // A factory can be sealed by deployed guards before enough vehicles
  // reach the muster point to launch a wave. One failed move in the
  // rear is not sufficient reason to pull guards off their posts.
  if (blocked.length >= 3 && !f.threats.length) {
    // Hovering tanks share the land exit before they can reach water.
    // A powered-down robot cannot use the space we would clear for it.
    const reserve = blocked.filter(
      (r) =>
        !wave.has(r.id) &&
        (f.units[r.type]!.movement === 'track' ||
          (f.tag(r.type, 'robot') && !f.h.low && f.has('robot-control'))),
    )
    for (const factory of f.my) {
      if (!f.profile[factory.type]!.factory) continue
      const local = reserve.filter((r) => distance(r, f.center(factory)) <= 9 ** 2)
      if (local.length < 3) continue
      // Once clear of the factory, hover tanks can take a different road.
      // Keep the established ground column's route. Only combine the two
      // queues if they are both backed up right at the same factory.
      const tracked = local.filter((r) => f.units[r.type]!.movement === 'track')
      const queue =
        tracked.length >= 3
          ? tracked
          : local.filter((r) => distance(r, nearest(r, factory, f.products[factory.type]!)) <= 4 ** 2)
      if (queue.length >= 3) {
        waiting.push(...queue)
        break
      }
    }
  }
  // Allied orders are private. A cluster of stationary tanks next to our
  // base is enough to check for obstructions, even between our own waves.
  const allies = f.teammates.filter(
    (r) =>
      f.tag(r.type, 'tank') &&
      f.units[r.type]!.movement === 'track' &&
      !r.combat?.moving &&
      !r.combat?.deployed,
  )
  const nearby = allies.filter((r) => distance(r, f.home) <= 24 ** 2)
  if (nearby.length >= 3) waiting.push(...nearby)
  // Two allied columns can also lock each other in a pass far from
  // either base. Require a failed move of our own and a local queue.
  // Mark only routes of tanks actually in the jam, never a lone sentry.
  const shared = new Set<Row>()
  if (allies.length >= 3) {
    const convoy = new Set<Row>()
    for (const r of stalled) {
      if (distance(r, f.home) <= 36 ** 2) continue
      const queue = allies.filter((a) => distance(a, r) <= 5 ** 2)
      if (queue.length < 3) continue
      shared.add(r)
      for (const a of queue) convoy.add(a)
    }
    waiting.push(...convoy)
  }
  // Our own garrison can seal a teammate's only footpath to a hut.
  // Use the known gap and observed crew position, never allied orders.
  const repair = f.gaps.size ? repairLane(f) : new Set<number>()
  const exit = blockedExit(f, blocked, waiting, infantry)
  if (!delivery && !waiting.length && !repair.size && !exit) return
  const key = (p: Point) => p.y * f.b.width + p.x
  const unsafe = groundFire(f, undefined, true)
  const busy = f.blocked()
  // A loaded Fortress can spend a long time waiting for its last
  // passenger. Let a real queue pass without unloading the crew or
  // interrupting an infantryman who is already boarding.
  const waitingFortress = (r: Row) =>
    r.type === 'bfrt' &&
    blocked.filter((t) => distance(t, r) <= 6 ** 2).length >= 3 &&
    !f.my.some((u) => {
      const mission = u.own!.status?.mission
      return mission?.kind === 'enter' && mission.target === r.id
    })
  const screen = f.my.filter((r) => {
    const d = f.profile[r.type]!
    const order = r.own!.order,
      mission = r.own!.status?.mission
    // A loaded miner can be waiting indefinitely for a dock on the
    // other side of a traffic jam. Leave moving and unloading trucks alone.
    const waitingForDock =
      d.miner &&
      !d.worker &&
      !r.combat?.working &&
      order.kind === 'idle' &&
      mission?.kind === 'gather' &&
      mission.returning &&
      !f.refineries.some((a) => distance(r, nearest(r, a, f.products[a.type]!)) <= 2)
    // A returning truck and an empty miner can meet in the only
    // single-file exit. The empty one has nothing to deliver. Move it
    // aside only when parked traffic has cut every road to the pad.
    const emptyBlocker =
      f.ore &&
      dock?.lane.has(key(r)) &&
      d.miner &&
      !d.worker &&
      !d.slaveMine &&
      !r.combat?.working &&
      !r.own!.status?.cargo &&
      order.kind === 'idle' &&
      (!mission ||
        (mission.kind === 'gather' &&
          !mission.returning &&
          !mission.target &&
          // After a delivery the truck briefly waits on the pad before
          // automatic departure. It is not stuck in the passing lane.
          !f.refineries.some((q) => {
            const pad = f.products[q.type]!.unload
            return pad && q.x + pad.x === r.x && q.y + pad.y === r.y
          })))
    if (
      !f.ready(r) ||
      (r !== oncoming && r !== exit?.guard && !waitingForDock && !emptyBlocker && !f.idle(r)) ||
      // A stranded attack wave can occupy every cell between the
      // barracks and the hut. Active orders still keep their priority.
      ((wave.has(r.id) || waiting.includes(r)) &&
        !shared.has(r) &&
        r !== exit?.guard &&
        !repair.has(key(r)) &&
        !delivery?.has(key(r))) ||
      (f.assigned.has(r.id) && !(emptyBlocker && f.standbyMiners?.has(r.id))) ||
      // The engineer is a repair IFV's crew, not an ongoing airlift or raid.
      (r.combat?.passengers && !f.repairCar(r) && !waitingFortress(r)) ||
      r.own!.controllers ||
      (r !== oncoming && r.combat?.moving)
    )
      return false
    if (waitingForDock || emptyBlocker || r === exit?.guard) return true
    if (f.units[r.type]!.movement === 'air') return r.combat?.parked && f.tag(r.type, 'transport')
    if (d.mcv || d.miner || d.worker) return false
    if (f.products[r.type]!.group === 'infantry')
      return (
        (mining?.has(key(r)) && !r.combat?.deployed) ||
        f.tag(r.type, 'basic') ||
        f.tag(r.type, 'sentry') ||
        f.tag(r.type, 'engineer') ||
        f.tag(r.type, 'suicide') ||
        f.tag(r.type, 'antiair') ||
        d.scout ||
        // A large pocket behind a factory can look open locally while
        // the only route out runs through an idle specialist. Yield to
        // a real queue, not to a lone vehicle passing a guard post.
        (!r.combat?.deployed &&
          f.tick % 225 === 0 &&
          waiting.length >= 3 &&
          blocked.filter((tank) => distance(r, tank) <= 4 ** 2).length >= 3)
      )
    return (
      f.products[r.type]!.group === 'vehicle' &&
      !r.combat?.deployed &&
      (d.armed || d.scout || f.tag(r.type, 'transport'))
    )
  })
  if (!screen.length) return
  waiting.sort((a, b) => distance(a, f.objective) - distance(b, f.objective))
  // Reserve the near part of several routes together. Shifting a
  // rifleman straight into the neighbouring column would block it.
  const lane = new Set(repair)
  const blockers = new Set(repair)
  if (exit) blockers.add(key(exit.guard))
  if (delivery)
    for (const k of delivery) {
      lane.add(k)
      blockers.add(k)
    }
  if (waiting.length) for (const k of f.driveways()) blockers.add(k)
  for (let i = 0; i < Math.min(5, waiting.length); i++) {
    const lead = waiting[((f.tick / 45) * 5 + i) % waiting.length]!
    const at = columnGoal(f, lead, f.objective, sites)
    if (!at) continue
    const path = f.roads.path(lead, at)
    if (!path?.length) continue
    const mark = (p: Point) => {
      lane.add(key(p))
      if (distance(p, lead) <= 10 ** 2) blockers.add(key(p))
    }
    let last: Point = lead
    for (const p of path.slice(0, 15)) {
      mark(p)
      if (last.x !== p.x && last.y !== p.y) {
        mark({ x: last.x, y: p.y })
        mark({ x: p.x, y: last.y })
      }
      last = p
    }
  }
  // A rifleman can pass or join up to two other friendly infantry.
  // Tanks still require an entire free cell. Avoid incoming reservations.
  const squads = new Map<number, number>()
  for (const r of f.my) {
    if (f.units[r.type]!.movement === 'air') continue
    if (f.products[r.type]!.group === 'infantry') squads.set(key(r), (squads.get(key(r)) ?? 0) + 1)
    if (r.combat?.moving) squads.set(key(r.combat.moving), 3)
  }
  let moved = 0
  // Units can cross ore and rubble. They should still park on a free
  // square away from the mine, the through lane and incoming traffic.
  let traffic: ReturnType<Front['layout']> | undefined
  for (const r of screen) {
    if (!blockers.has(key(r)) || f.threats.some((e) => distance(e, r) < 10 ** 2)) continue
    if (unsafe(r)) continue
    const movement = f.units[r.type]!.movement
    const foot = f.products[r.type]!.group === 'infantry'
    // The first safe turnout may be beyond a narrow, intact bridge
    // leading to the broken one. Never park on the deck or a driveway.
    const radius = repair.has(key(r)) ? 16 : 8
    const occupied = (k: number) =>
      (traffic ??= f.layout(f.rows, true)).has(k) && (!foot || (squads.get(k) ?? 3) >= 3)
    const local =
      movement === 'air'
        ? (p: Point) => f.connected('track', p, p)
        : localReach(
            f.b,
            r,
            movement,
            radius,
            (x, y) =>
              (x !== r.x || y !== r.y) &&
              (occupied(y * f.b.width + x) || (radius > 8 && unsafe({ x, y }))),
          )
    let dest: Point | undefined
    for (let n = 1; !dest && n <= radius; n++)
      for (const p of ring(r, 1, 1, n)) {
        if (
          lane.has(key(p)) ||
          f.roads.bridgeLanes.has(key(p)) ||
          f.driveways().has(key(p)) ||
          (busy.has(key(p)) && (!foot || (squads.get(key(p)) ?? 3) >= 3)) ||
          !local(p) ||
          unsafe(p) ||
          f.beyondLine(p) ||
          (r === exit?.guard && !exit.open(p))
        )
          continue
        dest = p
        break
      }
    if (!dest) continue
    traffic?.add(key(dest))
    busy.add(key(dest))
    squads.delete(key(dest))
    f.move(r, dest)
    f.standbyMiners?.delete(r.id)
    // A moving truck retains its old path even after the road clears.
    // The normal idle-miner order will pick a new route on the next step.
    if (departure && !f.assigned.has(departure.truck.id) && departure.lane.has(key(r)))
      f.issue(departure.truck, 'order:stop')
    if (++moved === 2) return
  }
}
