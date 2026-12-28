import { footprint, nearest, ring, type Point, type Row } from '@ra2remake/engine/modules/tactics/api.js'
import { distance, groundReach, localReach, type Front } from './front.js'
import { groundFire } from './geography.js'
import { columnGoal } from './column.js'
import { repairLane } from './bridges.js'

// An old layout, a capture or a teammate's construction can already
// have cut off a whole wave. Only sell a redundant, secondary production
// building if removing that one footprint proves a route to the front.
export function reopenRoad(f: Front, wave: ReadonlySet<number>, sites: Row[]) {
  // A placement sent this tick may be rejected. Wait for its observed footprint.
  if (f.tick % 300 || f.reserved.size || !f.land || f.threats.length || !sites.length || wave.size < 3)
    return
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

// The pathfinder correctly waits for friendly units. A sentry planted
// in a one-cell lane, however, may never move without an explicit order.
// Move only our own idle screen, before it is assigned another guard post.
export function clearLane(f: Front, wave: ReadonlySet<number>, sites: Row[]) {
  if (f.tick % 45 || (!wave.size && !f.teammates.length && !f.gaps.size)) return
  const waiting = f.armor.filter(
    (r) =>
      wave.has(r.id) &&
      f.idle(r) &&
      r.own!.status?.pathBlocked &&
      !r.combat?.deployed &&
      distance(r, f.home) <= 36 ** 2 &&
      !f.assigned.has(r.id),
  )
  // Allied orders are private. A cluster of stationary tanks next to our
  // base is enough to check for obstructions, even between our own waves.
  const allies = f.teammates.filter(
    (r) =>
      f.tag(r.type, 'tank') &&
      f.units[r.type]!.movement === 'track' &&
      !r.combat?.moving &&
      !r.combat?.deployed &&
      distance(r, f.home) <= 24 ** 2,
  )
  if (allies.length >= 3) waiting.push(...allies)
  // Our own garrison can seal a teammate's only footpath to a hut.
  // Use the known gap and observed crew position, never allied orders.
  const repair = f.gaps.size ? repairLane(f) : new Set<number>()
  if (!waiting.length && !repair.size) return
  const key = (p: Point) => p.y * f.b.width + p.x
  const unsafe = groundFire(f, undefined, true)
  const busy = f.blocked()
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
    if (
      !f.ready(r) ||
      (!waitingForDock && !f.idle(r)) ||
      // A stranded attack wave can occupy every cell between the
      // barracks and the hut. Active orders still keep their priority.
      (wave.has(r.id) && !repair.has(key(r))) ||
      f.assigned.has(r.id) ||
      r.combat?.passengers ||
      r.own!.controllers ||
      r.combat?.moving
    )
      return false
    if (waitingForDock) return true
    if (f.units[r.type]!.movement === 'air') return r.combat?.parked && f.tag(r.type, 'transport')
    if (d.mcv || d.miner || d.worker) return false
    if (f.products[r.type]!.group === 'infantry')
      return (
        f.tag(r.type, 'basic') ||
        f.tag(r.type, 'sentry') ||
        f.tag(r.type, 'engineer') ||
        f.tag(r.type, 'suicide') ||
        f.tag(r.type, 'antiair') ||
        d.scout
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
          f.beyondLine(p)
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
    if (++moved === 2) return
  }
}
